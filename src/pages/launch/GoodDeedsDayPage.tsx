/**
 * One day of good deeds (#/for/good-deeds-day): the page is the day. A flower of deeds that grows with the visitor's own numbers,
 * then a scroll from sunrise to night with a clock, and the morning after. Organisations open a 24-hour campaign from here.
 */
import { useEffect, useRef, useState } from 'react'
import { Button } from '../../components/ui/Button'
import { brand } from '../../config/brand'
import { ONE_DAY } from '../../config/oneDay'
import { audienceBySlug } from '../../content/audiences'
import type { OrgKind } from '../../domain/app'
import { seedWizard } from '../../lib/seedWizard'
import { Faq, PlacesNav, still, waTo } from '../places/shared'
import { LaunchShell } from './LaunchShell'
import './goodday.css'

const fmt = (n: number) => new Intl.NumberFormat('en-US').format(n)

type Who = 'school' | 'youth' | 'city' | 'org'
const WHO: { id: Who; t: string; kind: OrgKind; name: string }[] = [
  { id: 'school', t: 'בית ספר', kind: 'school', name: 'יום המעשים הטובים בבית הספר' },
  { id: 'youth', t: 'תנועת נוער', kind: 'youth', name: 'יום המעשים הטובים בסניף' },
  { id: 'city', t: 'עירייה', kind: 'community', name: 'יום המעשים הטובים בעיר' },
  { id: 'org', t: 'ארגון או עמותה', kind: 'nonprofit', name: 'יום המעשים הטובים אצלנו' },
]
/** hour, deeds so far (example), and what happens for each kind of organisation */
const DAY: { at: string; n: number; t: string; x: Record<Who, string> }[] = [
  { at: '07:30', n: 84, t: 'המעשה הראשון', x: { school: 'הקישור יוצא לקבוצות הכיתות. עוד לפני הצלצול מישהו כבר ויתר על התור בשער.', youth: 'הודעת בוקר טוב בקבוצות השבטים, עם קישור אחד. המדריכים מדווחים ראשונים.', city: 'המסך בכיכר נדלק על אפס. בתי הספר, הסניפים והעמותות מתחילים יחד.', org: 'הקישור יוצא לכל הצוות והמתנדבים. מצטרפים בלחיצה, בלי הרשמה.' } },
  { at: '10:00', n: 412, t: 'זה מדבק', x: { school: 'בהפסקה הגדולה המסך במסדרון מראה איזו כיתה מובילה, וכולם מחפשים למי לעזור.', youth: 'חניכים מדווחים מבית הספר. השבט שהיה אחרון בבוקר כבר במקום השני.', city: 'כל מוסד רואה את המספר שלו, והעיר רואה את כולם יחד.', org: 'הצוותים יוצאים לשטח: חלוקת מזון, ביקורים, סידור מחסן.' } },
  { at: '13:00', n: 1130, t: 'שעת כפל', x: { school: 'שעה אחת שבה כל מעשה שווה פי 2. בדיוק בזמן שחוזרים הביתה ויש למי לעזור.', youth: 'שעה אחת, נקודות כפולות. הקבוצות מתעוררות.', city: 'הודעה לכל המוסדות: השעה הקרובה נספרת כפול.', org: 'דחיפה באמצע היום, כשכולם צריכים אותה.' } },
  { at: '16:30', n: 1960, t: 'יוצאים החוצה', x: { school: 'ביקור אצל שכן מבוגר, עזרה עם אח קטן, ניקיון בגינה. מדווחים בשורה אחת, אפשר גם עם תמונה.', youth: 'הסניף יוצא לשכונה: אוספים, מנקים, מבקרים. מדווחים מהטלפון, תוך כדי.', city: 'פעילות בכל השכונות. מי שעובר ליד המסך סורק ומצטרף.', org: 'המתנדבים מדווחים מהשטח, ורכז אחד מאשר הכל מהטלפון.' } },
  { at: '19:30', n: 2870, t: 'כל הבית בפנים', x: { school: 'הורים ואחים מצטרפים מאותו טלפון, כל אחד בפרופיל שלו.', youth: 'מסדר ערב. המספר על המסך, ונשארו שעתיים לעקוף.', city: 'משפחות, קהילות ובתי כנסת משלימים את היום מהבית.', org: 'מסיימים את המשמרות, וסופרים גם את מה שכל אחד עשה בבית.' } },
  { at: '21:30', n: 3412, t: 'סוגרים את היום', x: { school: 'הספירה נעצרת. מחר בבוקר מקריאים את המספר במסדר.', youth: 'מכריזים על השבט המנצח, ובעיקר על כמה עשינו יחד.', city: 'מספר אחד על המסך בכיכר, של עיר שלמה.', org: 'סיכום מוכן לשליחה למתנדבים, לשותפים ולהנהלה.' } },
]
const prep: [string, string][] = [
  ['שבועיים לפני', 'פותחים את היום אצלנו ובוחרים משימות. יש סט מוכן, ואפשר להוסיף משלכם.'],
  ['שבוע לפני', 'מחלקים לכיתות, שבטים או צוותים, ומזמינים את מי שיאשר דיווחים.'],
  ['יום לפני', 'שולחים את המודעה המוכנה עם הקישור וה־QR.'],
  ['באותו בוקר', 'לוחצים על הפעלה. מכאן היום סופר את עצמו.'],
]

/** Every deed is a dot, laid out like the seeds of a sunflower. */
function Flower({ total }: { total: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const shown = useRef(0)
  const unit = total > 3000 ? 10 : 1
  const n = Math.round(total / unit)
  useEffect(() => {
    const c = ref.current, x = c?.getContext('2d')
    if (!c || !x) return
    const S = 560, dpr = Math.min(2, window.devicePixelRatio || 1)
    c.width = c.height = S * dpr
    const css = getComputedStyle(c)
    const cols = ['--sun', '--ember', '--coral', '--day-pink'].map((k) => css.getPropertyValue(k).trim())
    const R0 = 100, R1 = 272, k = (R1 * R1 - R0 * R0) / 3000, GA = Math.PI * (3 - Math.sqrt(5))
    const draw = (m: number) => {
      x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, S, S)
      for (let i = 0; i < m; i++) {
        const r = Math.sqrt(R0 * R0 + i * k), a = i * GA
        x.fillStyle = cols[Math.min(3, Math.floor(((r - R0) / (R1 - R0)) * 4))]
        x.beginPath(); x.arc(S / 2 + Math.cos(a) * r, S / 2 + Math.sin(a) * r, 1.5 + (r / R1) * 1.1, 0, 7); x.fill()
      }
    }
    const from = shown.current, t0 = performance.now()
    let raf = 0
    if (still()) { shown.current = n; draw(n); return }
    const step = (t: number) => {
      const p = Math.min(1, (t - t0) / 900), m = Math.round(from + (n - from) * (1 - Math.pow(1 - p, 3)))
      shown.current = m; draw(m)
      if (p < 1) raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [n])
  return <><canvas ref={ref} aria-hidden="true" /><small className="gdd-fl__u">{unit === 1 ? 'כל נקודה היא מעשה טוב אחד' : 'כל נקודה היא 10 מעשים טובים'}</small></>
}

export function GoodDeedsDayPage() {
  const page = audienceBySlug('good-deeds-day')!
  const [who, setWho] = useState<Who>('school')
  const [ppl, setPpl] = useState(300)
  const [each, setEach] = useState(4)
  const [hour, setHour] = useState(0)
  const list = useRef<HTMLOListElement>(null)
  const w = WHO.find((x) => x.id === who)!
  const total = ppl * each

  // The hour in the middle of the screen sets the sky, the sun and the clock.
  useEffect(() => {
    if (!list.current || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) setHour(Number((e.target as HTMLElement).dataset.i)) }), { rootMargin: '-50% 0px -49% 0px' })
    list.current.querySelectorAll('li').forEach((l) => io.observe(l))
    return () => io.disconnect()
  }, [])

  const open = () => seedWizard({ orgKind: w.kind, name: w.name, focus: 'goodday', hours: 24, competition: who === 'org' ? 'none' : 'group' })
  const ask = waTo(`היי, אנחנו ${w.t} ורוצים לעשות יום מעשים טובים. בערך ${fmt(ppl)} משתתפים. כמה זה עולה?`)
  const whoRow = (label: string) => <div className="gdd-who" role="group" aria-label={label}>{WHO.map((x) => <button key={x.id} type="button" aria-pressed={who === x.id} onClick={() => setWho(x.id)}>{x.t}</button>)}</div>

  return (
    <LaunchShell title={page.title} cta="יום אצלנו" ctaHref={ask}>
      <PlacesNav here="day" />
      <section className="gdd" aria-labelledby="gdd-t">
        <div className="container gdd__in">
          <div>
            <h1 id="gdd-t" className="h-display gdd__t">יום אחד.<b>כמה טוב נכנס בו?</b></h1>
            <p className="gdd__lead">ביום המעשים הטובים, או בכל יום שתבחרו, כל מי שאצלכם עושה, מדווח ורואה את המספר עולה. נסו עם המספרים שלכם.</p>
            {whoRow('מי אתם')}
            <div className="gdd-calc">
              <label><span>כמה אתם?</span><b className="num">{fmt(ppl)}</b><input type="range" min={20} max={2000} step={10} value={ppl} onChange={(e) => setPpl(Number(e.target.value))} /></label>
              <label><span>כמה מעשים לכל אחד?</span><b className="num">{each}</b><input type="range" min={1} max={10} value={each} onChange={(e) => setEach(Number(e.target.value))} /></label>
            </div>
            <div className="pl-two"><Button href={brand.startHref} variant="dark" size="lg" onClick={open}>פתחו יום כזה</Button><Button href={ask} variant="ghost" size="lg">כמה זה עולה לנו?</Button></div>
          </div>
          <div className="gdd-fl"><Flower total={total} /><p role="status"><b className="num">{fmt(total)}</b><span>מעשים טובים ביום אחד</span></p></div>
        </div>
      </section>

      <section className={`gdd-day h-${hour}`} aria-labelledby="gdd-d">
        <div className="gdd-sky" aria-hidden="true">
          {DAY.map((_, i) => <i key={i} className={`s${i}${i === hour ? ' on' : ''}`} />)}
          <span className="gdd-sun" style={{ ['--p' as string]: hour / (DAY.length - 1) }} />
          <p className="gdd-clock"><b className="num">{DAY[hour].at}</b><span><em className="num">{fmt(DAY[hour].n)}</em> מעשים <small className="pl-ex">לדוגמה</small></span></p>
        </div>
        <div className="container gdd-day__c">
          <div className="gdd-day__h"><h2 id="gdd-d">כך עובר היום</h2>{whoRow('היום של מי')}</div>
          <ol ref={list}>
            {DAY.map((d, i) => <li key={d.at} data-i={i}><div><time dateTime={d.at} className="num">{d.at}</time><h3>{d.t}</h3><p>{d.x[who]}</p></div></li>)}
          </ol>
        </div>
      </section>

      <section className="gdd-am" aria-labelledby="gdd-a">
        <div className="container gdd-am__in">
          <h2 id="gdd-a" className="h2 rv">ולמחרת בבוקר,<b>ההודעה שכולם מעבירים.</b></h2>
          <div className="gdd-note rv"><small>GiveMitz, דוגמה</small><b>אתמול עשינו יחד 3,412 מעשים טובים.</b><p>ביקורים, ארוחות, חיוכים, שיעורי בית עם אח קטן. תודה לכל מי שהוסיף אחד.</p></div>
        </div>
      </section>

      <section className="pl-sec" aria-labelledby="gdd-p">
        <div className="container">
          <h2 id="gdd-p" className="h2 rv">מה צריך להכין?<b>פחות ממה שנדמה.</b></h2>
          <ol className="gdd-prep">{prep.map(([t, d]) => <li key={t} className="rv"><h3>{t}</h3><p>{d}</p></li>)}</ol>
        </div>
      </section>

      <section className="gdd-price" aria-labelledby="gdd-c">
        <div className="container gdd-price__in">
          <div>
            <h2 id="gdd-c" className="h2 rv">יום אחד,<b>תשלום אחד.</b></h2>
            <p>{ONE_DAY ? <>עד <span className="num">{fmt(ONE_DAY.participants)}</span> משתתפים, יום שלם, בלי מנוי. יותר משתתפים? נתאים.</> : 'משלמים על היום עצמו, לפי מספר המשתתפים. בלי מנוי ובלי חיוב שחוזר. כתבו לנו כמה אתם, ונחזור עם מחיר.'}</p>
            <div className="pl-two"><Button href={ask} variant="dark" size="lg">{ONE_DAY ? 'להזמין את היום' : `מחיר ל־${fmt(ppl)} משתתפים`}</Button><Button href={brand.startHref} variant="ghost-light" size="lg" onClick={open}>לנסות בחינם עם הצוות</Button></div>
          </div>
          {ONE_DAY && <p className="gdd-price__n"><b className="num">₪{fmt(ONE_DAY.price)}</b></p>}
          <ul>{['דף משלכם עם ספירה חיה', 'משימות מוכנות ליום אחד', 'מסך גדול למסדרון, לאולם או לכיכר', 'קישור ו־QR לכל קבוצה', 'מודעות והודעות מוכנות', 'סיכום ותעודות למחרת'].map((x) => <li key={x}>{x}</li>)}</ul>
        </div>
      </section>
      <Faq items={page.faqs} title={<>שאלות<b>על היום.</b></>} />
      <p className="gdd-legal container">יום המעשים הטובים הוא יוזמה של עמותת רוח טובה. GiveMitz היא מערכת עצמאית שעוזרת לארגונים לנהל את היום אצלם.</p>
    </LaunchShell>
  )
}
