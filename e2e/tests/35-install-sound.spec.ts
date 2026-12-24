import { test, expect } from '../fixtures'

/**
 * חלק 2 של משימה 5, בכל מנוע (כרום, WebKit שהוא אייפון, Firefox):
 * - כפתור "להוסיף את הקמפיין למסך הבית": בדפדפן בלי חלון התקנה (אייפון, ספארי, פיירפוקס) מופיעה ההוראה שמתאימה לדפדפן הזה, ולא של כרום.
 * - סאונד: לפני מגע של המשתמש הדפדפן חוסם אותו; אסור שזה יזרוק שגיאה. אחרי מגע, קובצי הסאונד של הקופסאות נטענים
 *   ומתפענחים במנוע הזה (כל מנוע בוחר פורמט אחר), ושום דבר לא נשבר. גם הסאונד של החידון נבדק כאן בלי לגעת בקוד שלו.
 * שגיאה בקונסול או חריגה שלא נתפסה (גם הבטחה שנדחתה) מכשילה את הבדיקה (fixtures.ts).
 */
const ENGINE = process.env.E2E_BROWSER ?? 'chromium'

test('כפתור "להוסיף למסך הבית": ההוראה של הדפדפן הזה', async ({ page }, info) => {
  test.skip(!['phone', 'desktop'].includes(info.project.name), 'טלפון ומחשב')
  await page.goto('/#/c/demo')
  await page.getByRole('button', { name: 'להוסיף את הקמפיין למסך הבית' }).click()
  const toast = page.locator('.ui-toast').last()
  // כרום עשוי להציע חלון התקנה משלו (beforeinstallprompt), ואז אין הודעה; ב-WebKit וב-Firefox אין חלון כזה, ולכן חייבת להופיע הוראה
  if (ENGINE === 'chromium' && !(await toast.isVisible({ timeout: 3000 }).catch(() => false))) return
  await expect(toast).toBeVisible()
  const text = await toast.innerText()
  const want = ENGINE === 'webkit' ? (info.project.name === 'phone' ? 'באייפון ובאייפד' : 'בספארי במחשב') : ENGINE === 'firefox' ? 'בפיירפוקס' : 'בכרום'
  expect(text, `ב-${ENGINE} ${info.project.name}`).toContain(want)
})

test('סאונד: חסום לפני מגע בלי שגיאות, ואחרי מגע הקבצים נטענים ומתנגנים', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone', 'אותו קוד בכל רוחב')
  await page.goto('/#/campaigns')
  await page.evaluate(async () => {
    const boxes = await import('/src/features/boxes/sound.ts' as string)
    const quiz = await import('/src/features/quiz/sound.ts' as string)
    Object.assign(window, { __boxes: boxes, __quiz: quiz })
    localStorage.setItem('gm:boxes:mute', '0')
    // בלי מגע: הדפדפן רשאי לחסום. שום דבר לא צריך לזרוק
    boxes.armAudio(); boxes.setMuted(false); boxes.sfx.knock(0); boxes.sfx.burst(3)
    quiz.sound.unlock(); quiz.sound.setLoop('lobby'); quiz.sound.play('right')
    const b = document.createElement('button')
    b.textContent = 'מגע'; b.style.cssText = 'position:fixed;top:0;left:0;z-index:99999;width:80px;height:40px'
    b.onclick = () => { boxes.armAudio(); boxes.setMuted(false); quiz.sound.unlock() }
    document.body.append(b)
  })
  await page.waitForTimeout(800)
  await page.getByRole('button', { name: 'מגע' }).click()
  const want = await page.evaluate(() => (window as unknown as { __boxes: { CORE_SFX: string[] } }).__boxes.CORE_SFX.length)
  await expect.poll(() => page.evaluate(() => (window as unknown as { __boxes: { audioState(): { loaded: number } } }).__boxes.audioState().loaded), { message: `קובצי הסאונד של הקופסאות התפענחו ב-${ENGINE}`, timeout: 20_000 }).toBe(want)
  const state = await page.evaluate(async () => {
    const w = window as unknown as { __boxes: { sfx: Record<string, (...a: number[]) => void> }; __quiz: { sound: { on: boolean; ctx: AudioContext | null; play(k: string): void; setLoop(l: string | null): void } } }
    w.__boxes.sfx.burst(3); w.__boxes.sfx.reveal(0, 1, 1); w.__boxes.sfx.fanfare(2)
    w.__quiz.sound.play('right')
    await new Promise((r) => setTimeout(r, 600))
    const s = { quizOn: w.__quiz.sound.on, quizState: w.__quiz.sound.ctx?.state ?? 'none' }
    w.__quiz.sound.setLoop(null)
    return s
  })
  // מצב ההקשר תלוי גם בהתקן שמע במכונה (במכונת CI אין רמקול), ולכן הוא נרשם ולא נבדק. הפענוח והיעדר השגיאות כן נבדקים.
  info.annotations.push({ type: 'audio', description: `${ENGINE}: ${JSON.stringify(state)}` })
  console.log(`AUDIO ${ENGINE}: ${JSON.stringify(state)}`)
})
