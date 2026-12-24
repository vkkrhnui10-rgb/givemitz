// אבחון בתוך יומן הג'וב, כי את ה-artifact לא תמיד אפשר להוריד: לכל בדיקה שנכשלה, תמונת הנגישות של הדף בזמן הכישלון
// (error-context.md) ותשובות ה-4xx/5xx של השרת בזמן הבדיקה. עם GM_PRINT_SHOTS=1 גם צילומי הכישלון, כ-base64 בין סימנים.
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs'
import { join } from 'node:path'
const root = new URL('.', import.meta.url).pathname
const res = existsSync(join(root, 'results.json')) ? JSON.parse(readFileSync(join(root, 'results.json'))) : { suites: [] }
const walk = (s, f) => { for (const c of s.suites ?? []) walk(c, f); for (const sp of s.specs ?? []) for (const t of sp.tests) f(sp, t) }
walk(res, (sp, t) => {
  const last = t.results.at(-1); if (!last || last.status === 'passed' || last.status === 'skipped' || t.status === 'expected') return
  console.log(`\n===== FAILED: ${sp.title} [${t.projectName}]`)
  for (const a of last.attachments ?? []) {
    if (a.name === 'server-4xx-5xx.json' && a.body) console.log('--- server 4xx/5xx:\n' + Buffer.from(a.body, 'base64').toString().slice(0, 6000))
    if (a.name === 'error-context' && a.path && existsSync(a.path)) console.log('--- page:\n' + readFileSync(a.path, 'utf8').slice(0, 12000))
    if (process.env.GM_PRINT_SHOTS === '1' && a.contentType === 'image/png' && a.path && existsSync(a.path)) console.log(`--- PNG-BEGIN ${a.name}\n${readFileSync(a.path).toString('base64')}\n--- PNG-END`)
  }
})
// צילומים שבדיקה שמרה בכוונה (למשל למדריכים או לסקירת עיצוב), רק כשמבקשים
const shots = join(root, 'shots-out')
if (process.env.GM_PRINT_SHOTS === '1' && existsSync(shots)) for (const f of readdirSync(shots)) if (f.endsWith('.png') && statSync(join(shots, f)).size < 3_000_000) console.log(`--- PNG-BEGIN ${f}\n${readFileSync(join(shots, f)).toString('base64')}\n--- PNG-END`)
