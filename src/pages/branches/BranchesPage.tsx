/**
 * For youth movement branches. The visitor types the name of the branch and its tribes, sees them on the real screens, and the
 * button opens the wizard with all of it filled in.
 */
import { pageTitle } from '../../content/pages'
import { useEmergency } from '../../lib/emergency'
import { WAR_HERO, WAR_WHEN, warLook } from '../../content/emergency'
import { useEffect, useRef, useState } from 'react'
import { Check } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { brand } from '../../config/brand'
import { planById } from '../../config/plans'
import { seedWizard } from '../../lib/seedWizard'
import photo from '../../assets/img/ariel-photo.webp'
import { LaunchShell } from '../launch/LaunchShell'
import { Faq, Final, How, Ink, PlacesNav, still, waTo } from '../places/shared'
import { Raise } from '../places/Raise'
import { HeroSide } from '../places/HeroSide'
import { Wow } from '../places/Wow'
import { Praise, When } from '../places/Extras'
import { MessagesPhone } from './MessagesPhone'
import { ShirtPull } from './ShirtPull'
import './branches-hero.css'

const nights = [
  ['טבלת אקסל שמתעדכנת בחצות', 'הניקוד מתעדכן לבד אחרי כל אישור'],
  ['צילומי מסך של דיווחים מחמש קבוצות', 'כל הדיווחים במקום אחד, מאשרים כמה יחד'],
  ['מדריך שלא יודע כמה השבט שלו צבר', 'כל מדריך רואה ומאשר את השבט שלו'],
  ['לעצב מודעה בכל ערב מחדש', 'מודעות והודעות מוכנות, עם המספרים של היום'],
  ['ויכוח מי באמת ניצח', 'טבלה אחת שכולם רואים'],
]


const faqs: [string, string][] = [
  ['החניכים צריכים להוריד אפליקציה?', 'לא. נכנסים מקישור, בוחרים שם ושבט ומתחילים. בלי מייל, בלי טלפון ובלי סיסמה.'],
  ['ומה עם חניך בלי טלפון?', 'כמה חניכים יכולים לדווח מאותו מכשיר, כל אחד בפרופיל שלו. גם הורים יכולים לדווח בשם הילדים.'],
  ['מי מוודא שהדיווחים אמיתיים?', 'אתם. בוחרים אילו משימות נספרות מיד ואילו מחכות לאישור של המדריך.'],
  ['אפשר בלי תחרות?', 'כן. אפשר להציב יעד אחד לכל הסניף, שכולם מתקדמים אליו יחד בלי דירוג.'],
  ['זה מתאים גם לסניף קטן?', 'כן. גם שני שבטים מספיקים כדי שיהיה מעניין, ואפשר גם יעד משותף בלי שבטים.'],
  ['אפשר עזרה בהקמה?', 'כן. כתבו לנו בוואטסאפ ונעבור על זה יחד.'],
]

/** The neck of a movement shirt: blue collar, metal eyelets, and one red lace threaded from end to end, led by its metal tip. */
const HOLES = [[244, 50], [356, 50], [268, 100], [332, 100], [252, 150], [348, 150]]
const LACE = 'M180 262C190 176 180 130 183 78C186 30 214 14 244 50L332 100L252 150H348L268 100L356 50C386 14 416 32 418 78C420 128 408 170 416 236'
function Lace() {
  const svg = useRef<SVGSVGElement>(null)
  useEffect(() => {
    const el = svg.current, path = el?.querySelector<SVGPathElement>('.bh__cord'), tip = el?.querySelector<SVGGElement>('.bh__head')
    if (!el || !path?.getTotalLength || !tip || still()) return
    const len = path.getTotalLength(), lines = el.querySelectorAll<SVGPathElement>('.bh__run path')
    let raf = 0, from = 0
    const draw = (t: number) => {
      from ||= t
      const x = Math.min(1, Math.max(0, (t - from - 250) / 2600))
      const at = (0.5 - Math.cos(Math.PI * x) / 2) * len // a hand pulling: slow to start, slow to arrive
      lines.forEach((l) => { l.style.strokeDashoffset = String(1 - at / len) })
      const a = path.getPointAtLength(Math.max(0, at - 1)), b = path.getPointAtLength(Math.min(len, at + 1)), head = path.getPointAtLength(at)
      tip.setAttribute('transform', `translate(${head.x} ${head.y}) rotate(${(Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI - 90})`)
      if (x < 1) raf = requestAnimationFrame(draw)
      else el.classList.add('is-tied') // the last pull: the lace tightens once and settles
    }
    // tied in front of the reader, not while it is still below the screen
    const go = () => { raf ||= requestAnimationFrame(draw) }
    if (typeof IntersectionObserver === 'undefined') { go(); return () => cancelAnimationFrame(raf) }
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { go(); io.disconnect() } }, { threshold: 0.35 })
    io.observe(el)
    return () => { io.disconnect(); cancelAnimationFrame(raf) }
  }, [])
  return (
    <svg className="bh__lace" viewBox="0 0 600 300" aria-hidden="true" ref={svg}>
      <path className="bh__neck" d="M206 -12H394L300 214Z" />
      <path className="bh__fold" d="M300 206V300" /><path className="bh__hem" d="M196 -12L292 214M404 -12L308 214" />
      <path className="bh__col" d="M206 -12L276 62L176 104L88 40L104 -12Z" /><path className="bh__col" d="M394 -12L324 62L424 104L512 40L496 -12Z" />
      {HOLES.map(([x, y]) => <circle key={`${x}-${y}`} className="bh__eye" cx={x} cy={y} r={8.5} />)}
      <g className="bh__pull">
        <g className="bh__run"><path className="bh__sh" pathLength={1} d={LACE} /><path className="bh__cord" pathLength={1} d={LACE} /><path className="bh__shine" pathLength={1} d={LACE} /></g>
        <rect className="bh__tip" x={174.5} y={256} width={11} height={27} rx={3} transform="rotate(5 180 262)" />
        <g className="bh__head" transform="translate(416 236) rotate(-7)"><rect className="bh__tip" x={-5.5} y={-6} width={11} height={27} rx={3} /></g>
      </g>
      <path className="bh__braid" d={LACE} />
      {HOLES.map(([x, y]) => <g key={`r${x}-${y}`} className="bh__rim"><circle cx={x} cy={y} r={10} /><circle cx={x} cy={y} r={12.4} /></g>)}
    </svg>
  )
}

export function BranchesPage() {
  const [name, setName] = useState('')
  const [tribes, setTribes] = useState(['נבטים', 'ניצנים', 'מעלות', 'מעפילים'])
  const plan = planById('regular')
  const branch = name.trim()
  const war = useEmergency()
  const open = () => seedWizard({ orgKind: 'youth', name: war ? `${branch || 'הסניף'} לניצחון` : branch ? `המבצע של סניף ${branch}` : '', groups: tribes, competition: 'group' })
  const go = branch ? `פתחו את המבצע של ${branch}` : 'פתחו מבצע לסניף'

  return (
    <LaunchShell title={pageTitle('branches')} cta="הקימו מבצע">
      <PlacesNav here="branches" />
      <section className="bh spl" aria-labelledby="br-t">
        <div className="container">
        <div className="spl__t">
          <p className="bh__tag">{war || 'קמפיין גיוס מעשים טובים!!'}</p>
          <h1 id="br-t">{war ? WAR_HERO.branches.a : 'המבצע שהסניף שלכם'}<b>{war ? WAR_HERO.branches.b : 'לא ישכח'}</b></h1>
          <p>{war ? WAR_HERO.branches.p : 'כמו קמפיין גיוס, רק שבמקום כסף מגייסים תהילים, לימוד ומעשים טובים. שבט מול שבט, והמספר רץ מול כולם.'}</p>
          <Raise start={1960} goal={3000} who={[['נועה', 'אמרה פרק תהילים'], ['איתי', 'למד חצי שעה'], ['רוני', 'ביקר שכן מבוגר'], ['אביב', 'הביא חבר לפעולה'], ['מיכל', 'הכינה כריכים לחיילים']]} />
          <div className="pl-try"><input value={name} maxLength={22} onChange={(e) => setName(e.target.value)} placeholder="איך קוראים לסניף שלכם?" aria-label="שם הסניף" autoComplete="off" /><Button href={brand.startHref} variant="primary" size="lg" onClick={open}>פתחו מבצע בחינם</Button></div>
          <div className="br-tribes" role="group" aria-label="השבטים שלכם"><span>השבטים שלכם:</span>{tribes.map((t, i) => <input key={i} value={t} maxLength={10} aria-label={`שבט ${i + 1}`} onChange={(e) => setTribes((x) => x.map((y, k) => (k === i ? e.target.value : y)))} />)}</div>
        </div>
        <HeroSide look={war ? { ...warLook(branch ? `סניף ${branch} לניצחון` : 'הסניף פועל לניצחון', war), groupNames: tribes.map((t, i) => t.trim() || `שבט ${i + 1}`) } : { name: branch ? `סניף ${branch}` : 'המבצע של הסניף', description: 'כל פרק, כל לימוד וכל מעשה טוב מקדמים את השבט.', groupNames: tribes.map((t, i) => t.trim() || `שבט ${i + 1}`), goalValue: 1960, goal: { label: 'מעשים טובים', target: 3000, bonus: 4000 }, plain: true }} />
        </div>
      </section>

      <div className="bh-tie" aria-hidden="true"><Lace /></div>

      <Ink id="br-h"><How id="br-h" what="הקומונרית פותחת אתר למבצע של הסניף. החניכים מדווחים מה עשו, כל דיווח מוסיף נקודות לשבט, וכל הסניף רואה מי מוביל וכמה עשינו ביחד." who="החניכים" head="המדריכים" /></Ink>

      <section className="br-story" aria-labelledby="br-s">
        <img src={photo} width={1000} height={444} alt="חניכי סניף אריאל קריית מלאכי בחולצות כחולות, מרימים ידיים במגרש הכדורסל" loading="lazy" decoding="async" />
        <div className="container">
          <p className="br-story__n"><b className="num">40,000</b><span>פרקי תהילים. שישה שבטים. כארבעה ימים.</span></p>
          <div>
            <h2 id="br-s" className="h2 rv">זה התחיל בסניף אחד<b>שלא יכול היה להיפגש.</b></h2>
            <p className="is-t">במבצע עם כלביא, כשאי אפשר היה לקיים פעילות רגילה, קם בסניף אריאל קריית מלאכי ״מבצע סיירת עם כלביא״: תהילים, מעשים טובים, חידות וכפתורי הפתעה, ותחרות בין ששת השבטים. מהמבצע הזה נולדה GiveMitz.</p>
          </div>
        </div>
      </section>

      <Praise />

      <When id="br-when" items={war ? WAR_WHEN : [
        ['בחודש ארגון', 'כל הסניף כבר בתחרות, ועכשיו גם המעשים הטובים נספרים.'],
        ['לפני חג', 'שבוע או שבועיים של אווירה, עם יעד שמגיעים אליו יחד.'],
        ['בחופש', 'כשאין בית ספר ואין שגרה, יש לחניכים סיבה להיכנס כל יום.'],
        ['בזמן מלחמה', 'תהילים ומעשים טובים לחיזוק העם ולהצלחה במלחמה. כל אחד מהבית, וזה מצטבר.'],
        ['לזכר או לרפואה', 'מעשים טובים, תהילים ולימוד לשם אדם יקר, עם מספר שגדל מול העיניים.'],
        ['בפתיחת שנה', 'דרך להכניס את השבטים החדשים לעניינים כבר בשבוע הראשון.'],
      ]} />

      <section className="pl-sec" aria-labelledby="br-n">
        <div className="container">
          <h2 id="br-n" className="h2 rv">הלילה של הקומונרית,<b>לפני ואחרי.</b></h2>
          <div className="br-night">
            <div><h3>בלי GiveMitz</h3><ul>{nights.map(([was]) => <li key={was}>{was}</li>)}</ul></div>
            <div><h3>עם GiveMitz</h3><ul>{nights.map(([, now]) => <li key={now}><Check aria-hidden="true" />{now}</li>)}</ul></div>
          </div>
        </div>
      </section>

      <section className="pl-sec" aria-labelledby="br-w"><div className="container"><Wow id="br-w" group="השבט" first={['race', 'box']} /></div></section>

      <section className="pl-white" aria-labelledby="br-m">
        <div className="container">
          <h2 id="br-m" className="h2 rv">מה נוחת<b>בקבוצת הסניף.</b></h2>
          <MessagesPhone group={branch ? `סניף ${branch}` : 'קבוצת הסניף'} />
        </div>
      </section>

      <ShirtPull />

      <section className="pl-sec" aria-labelledby="br-p">
        <div className="container">
          <h2 id="br-p" className="h2 rv">מבצע אחד,<b>תשלום אחד.</b></h2>
          <div className="pl-price">
            <div className="pl-price__n"><b className="num">₪{plan.price}</b><p>לכל המבצע, עד <span className="num">{plan.participants}</span> חניכים, 30 ימים. בלי מנוי.</p><Button href={brand.startHref} variant="primary" size="lg" onClick={open}>{go}</Button></div>
            <div><p className="pl-inc">מה כלול, בלי תוספת תשלום</p><ul>{['תחרות בין השבטים ומסך גדול', 'קופסאות הפתעה, חידות ומשימות בזק', 'חידון חי מכל טלפון', 'מדריך לכל שבט שמאשר דיווחים', 'מודעות והודעות מוכנות', 'תעודה לכל חניך'].map((x) => <li key={x}><Check aria-hidden="true" />{x}</li>)}</ul><a className="pl-a" href="#/pricing">סניף גדול יותר? כל המסלולים</a></div>
          </div>
        </div>
      </section>
      <div className="pl-gap" />
      <Faq items={faqs} />
      <Final t="הסניף שלכם" b="יכול להתחיל הערב." p="מנסים בחינם עם צוות המדריכים, עד 10 משתתפים ל־72 שעות. משלמים רק כשהמבצע יוצא לכל החניכים.">
        <Button href={brand.startHref} variant="dark" size="lg" onClick={open}>{go}</Button>
        <a className="final__link" href={waTo(`היי, אני מסניף ${branch || '___'} ורוצה לשמוע על מבצע לסניף`)}>להתייעץ בוואטסאפ</a>
      </Final>
    </LaunchShell>
  )
}
