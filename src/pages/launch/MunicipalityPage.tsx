/**
 * For cities and regional councils (#/for/municipalities): the city as a map. The organiser writes the name of the city on the
 * street sign and picks who takes part; the map and the board follow. The button opens the real city tool, prefilled.
 * Facts come from features/city (modes, fairness per participant, consent, aggregates only). Numbers on the map are examples.
 */
import { useState } from 'react'
import { Check, Copy, EyeOff } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { copyText } from '../../components/ui/kit'
import { DEMO_CITY_SLUG, cityLink } from '../../api/city'
import { audienceBySlug } from '../../content/audiences'
import { CITY_DRAFT_KEY, CITY_TEMPLATES } from '../../features/city/generatorCity'
import { Faq, PlacesNav, waTo } from '../places/shared'
import { LaunchShell } from './LaunchShell'
import './municipality.css'

type Mode = 'schools' | 'movements' | 'goal'
type Unit = { n: string; x: number; y: number; ppl: number; deeds: number }
const UNITS: Record<Mode, Unit[]> = {
  schools: [
    { n: 'בית ספר הגפן', x: 500, y: 110, ppl: 300, deeds: 870 }, { n: 'בית ספר האלון', x: 160, y: 130, ppl: 540, deeds: 1296 },
    { n: 'בית ספר הרקפת', x: 530, y: 350, ppl: 180, deeds: 594 }, { n: 'בית ספר הזית', x: 130, y: 385, ppl: 420, deeds: 840 },
  ],
  movements: [
    { n: 'סניף הגבעה', x: 420, y: 80, ppl: 95, deeds: 304 }, { n: 'סניף הפארק', x: 110, y: 250, ppl: 120, deeds: 336 },
    { n: 'סניף המרכז', x: 400, y: 330, ppl: 160, deeds: 400 }, { n: 'סניף הנחל', x: 225, y: 430, ppl: 70, deeds: 154 },
  ],
  goal: [
    { n: 'בתי ספר', x: 500, y: 110, ppl: 0, deeds: 3600 }, { n: 'תנועות נוער', x: 110, y: 250, ppl: 0, deeds: 1190 },
    { n: 'קהילות', x: 530, y: 350, ppl: 0, deeds: 1420 }, { n: 'עמותות', x: 130, y: 400, ppl: 0, deeds: 890 },
  ],
}
const TABS: { id: Mode; t: string; d: string }[] = [
  { id: 'schools', t: 'בין בתי הספר', d: 'כל בית ספר מריץ מבצע משלו, וכל העיר רואה מי מוביל.' },
  { id: 'movements', t: 'בין תנועות הנוער', d: 'סניפים מכל התנועות באותה טבלה, בחסד, בהתנדבות ובלימוד.' },
  { id: 'goal', t: 'כולם למטרה אחת', d: 'בלי תחרות ובלי דירוג. כל מעשה בכל שכונה מקרב את אותו יעד.' },
]
const GOAL = 10000
const fmt = (n: number) => new Intl.NumberFormat('en-US').format(n)

const road: [string, string][] = [
  ['פותחים מבצע עירוני', 'בוחרים שם, תאריכים ומי משתתף. זה טופס אחד.'],
  ['שולחים קוד', 'כל מוסד מקבל קוד הצטרפות. מי שמצטרף מאשר בדיוק מה הוא משתף.'],
  ['כל מוסד רץ לבד', 'המשימות, הצוות והאישורים נשארים אצל בית הספר או הסניף.'],
  ['העיר רואה הכל יחד', 'לוח ציבורי ומסך גדול לכיכר, לאולם או ללובי של העירייה.'],
]
const causes: [string, string][] = [
  ['עיר שדואגת לוותיקים', 'ביקורים, שיחות טלפון וקניות לשכנים מבוגרים.'],
  ['לזכרו ולזכרה', 'מעשים טובים של כל העיר לזכר בני העיר.'],
  ['שבוע של שכנות טובה', 'כל בניין, כל רחוב, מכירים את מי שגר ממול.'],
  ['עיר קוראת', 'דקות קריאה מכל הגנים, בתי הספר והספריות.'],
  ['עיר נקייה', 'פינה אחת לכל כיתה או סניף, והתוצאה נראית ברחוב.'],
  ['ביחד בימי חירום', 'כשאי אפשר להתאסף, עדיין אפשר לעשות משהו יחד.'],
]

function CityMap({ mode, city }: { mode: Mode; city: string }) {
  const units = UNITS[mode]
  const best = mode === 'goal' ? -1 : units.reduce((b, u, i) => (u.deeds / u.ppl > units[b].deeds / units[b].ppl ? i : b), 0)
  const total = units.reduce((a, u) => a + u.deeds, 0)
  return (
    <svg className={`mun-map mun-map--${mode}`} viewBox="0 0 640 500" role="img" aria-label={`מפה מצוירת של ${city}, עם ${units.length} מוקדים משתתפים. המספרים לדוגמה.`}>
      <rect width="640" height="500" rx="28" className="m-land" />
      <path className="m-water" d="M640 0H470C500 40 560 60 580 120S610 210 640 230Z" />
      <path className="m-park" d="M0 300C60 280 110 300 150 330S230 370 210 420 120 500 60 500H28A28 28 0 0 1 0 472Z" /><circle className="m-park" cx="330" cy="55" r="46" />
      {[[40, 40, 92, 58], [160, 26, 96, 46], [36, 150, 74, 60], [225, 150, 62, 74], [430, 170, 88, 52], [540, 260, 72, 44], [270, 390, 92, 74], [396, 400, 80, 66], [500, 420, 100, 56], [420, 60, 52, 70], [170, 210, 40, 80], [350, 130, 50, 60]].map(([x, y, w, h], i) => <rect key={i} className="m-block" x={x} y={y} width={w} height={h} rx="7" />)}
      <g className="m-road"><path d="M-10 118C120 100 210 120 320 250S520 420 650 400" /><path d="M-10 350C90 330 200 330 320 250S470 100 540 -10" /><path d="M320 250C330 340 300 430 320 510" /><path d="M320 250C300 150 270 70 280 -10" /><path d="M150 -10C140 140 170 260 90 510" className="m-road--s" /><path d="M500 -10C460 160 560 300 480 510" className="m-road--s" /></g>
      {units.map((u) => <path key={u.n} className="m-link" pathLength={1} d={`M${u.x} ${u.y}Q${(u.x + 320) / 2 + 20} ${(u.y + 250) / 2 - 30} 320 250`} />)}
      <g className="m-hub"><circle cx="320" cy="250" r="52" /><circle cx="320" cy="250" r="44" pathLength={1} className="m-hub__p" style={{ strokeDasharray: `${mode === 'goal' ? total / GOAL : 1} 1` }} /><text x="320" y={mode === 'goal' ? 246 : 257} className="m-hub__n">{mode === 'goal' ? fmt(total) : 'העיר'}</text>{mode === 'goal' && <text x="320" y="268" className="m-hub__s">{`מתוך ${fmt(GOAL)}`}</text>}</g>
      {units.map((u, i) => (
        <g key={`${mode}${u.n}`} className={`m-pin${i === best ? ' is-best' : ''}`} style={{ ['--d' as string]: `${i * 90}ms` }}>
          <path d={`M${u.x} ${u.y}l-15 -24a18 18 0 1 1 30 0Z`} /><circle cx={u.x} cy={u.y - 33} r="7" />
          <rect x={u.x - 72} y={u.y + 6} width="144" height="30" rx="8" /><text x={u.x} y={u.y + 27}>{u.n}</text>
        </g>
      ))}
    </svg>
  )
}

export function MunicipalityPage() {
  const page = audienceBySlug('municipalities')!
  const [name, setName] = useState('')
  const [mode, setMode] = useState<Mode>('schools')
  const [fair, setFair] = useState(true)
  const [copied, setCopied] = useState(false)
  const city = name.trim()
  const units = [...UNITS[mode]].sort((a, b) => (mode === 'goal' ? b.deeds - a.deeds : b.deeds / b.ppl - a.deeds / a.ppl))
  const two = [{ n: 'בית ספר גדול', ppl: 620, deeds: 930 }, { n: 'בית ספר קטן', ppl: 140, deeds: 420 }].map((x) => ({ ...x, v: fair ? x.deeds / x.ppl : x.deeds })).sort((a, b) => b.v - a.v)
  const pitch = `יש לי רעיון ל${city || 'עיר'}: מבצע עירוני אחד של מעשים טובים. בתי הספר ותנועות הנוער משתתפים, כל מוסד מנהל את שלו, ואנחנו רואים את כל העיר על לוח אחד. לא אוספים כסף ולא פרטים אישיים של ילדים. אפשר לראות דוגמה כאן: ${location.origin}/#/cv/${DEMO_CITY_SLUG}`
  const open = () => {
    const t = CITY_TEMPLATES[{ schools: 'lib-city-schools', movements: 'lib-city-movements', goal: 'lib-city-goal' }[mode]]
    try { sessionStorage.setItem(CITY_DRAFT_KEY, JSON.stringify({ ...t, ...(city ? { cityName: city } : {}) })) } catch { /* the form opens empty */ }
  }
  const tab = TABS.find((x) => x.id === mode)!
  const ask = waTo(`היי, אני מ${city || 'רשות ___'} ורוצה לשמוע על מבצע עירוני של מעשים טובים`)

  return (
    <LaunchShell title={page.title} cta="דברו איתנו" ctaHref={ask}>
      <PlacesNav here="city" />
      <section className="mun" aria-labelledby="mun-t">
        <div className="container mun__in">
          <div className="mun__copy">
            <label className="mun-sign"><small>רחוב המעשים הטובים</small><span className="sr-only">שם העיר או המועצה</span><input value={name} maxLength={20} onChange={(e) => setName(e.target.value)} placeholder="כתבו את שם העיר" autoComplete="off" /></label>
            <h1 id="mun-t" className="h-display mun__t">עיר שלמה<b>מתחרה בלעשות טוב.</b></h1>
            <p className="mun__lead">מבצע עירוני אחד: בתי ספר מול בתי ספר, תנועות נוער מול תנועות נוער, או כל העיר יחד למטרה אחת. כל מוסד מנהל את שלו, ואתם רואים את כל העיר על לוח אחד.</p>
            <div className="pl-two"><Button href={ask} variant="dark" size="lg">{city ? `רוצים כזה ב${city}` : 'רוצים כזה בעיר שלנו'}</Button><Button href={cityLink.view(DEMO_CITY_SLUG)} variant="white" size="lg">לוח עירוני לדוגמה</Button></div>
          </div>
          <div className="mun__side">
            <div className="mun-tabs" role="group" aria-label="מי משתתף">{TABS.map((t) => <button key={t.id} type="button" aria-pressed={mode === t.id} onClick={() => setMode(t.id)}>{t.t}</button>)}</div>
            <CityMap mode={mode} city={city || 'העיר'} />
          </div>
          <div className="mun-board" aria-live="polite">
            <div><b>{city ? `הלוח של ${city}` : 'הלוח העירוני'} <span className="pl-ex">לדוגמה</span></b><p>{tab.d}</p></div>
            <ol>
              {units.map((u, i) => <li key={u.n}>{mode !== 'goal' && <span className="num">{i + 1}</span>}<b>{u.n}</b><em className="num">{mode === 'goal' ? fmt(u.deeds) : (u.deeds / u.ppl).toFixed(1)}</em><small>{mode === 'goal' ? 'מעשים' : 'מעשים למשתתף'}</small></li>)}
            </ol>
          </div>
        </div>
      </section>

      <section className="mun-fair" aria-labelledby="mun-f">
        <div className="container mun-fair__in">
          <div>
            <h2 id="mun-f" className="h2 rv">גם בית ספר קטן<b>יכול לנצח.</b></h2>
            <p className="rv">כשסופרים רק סך הכול, הגדולים מנצחים עוד לפני שהתחילו. לכן אפשר לדרג לפי ממוצע למשתתף, ולקבוע כמה משתתפים צריך כדי להיכנס לטבלה.</p>
            <div className="mun-tabs" role="group" aria-label="איך מדרגים"><button type="button" aria-pressed={!fair} onClick={() => setFair(false)}>לפי סך הכול</button><button type="button" aria-pressed={fair} onClick={() => setFair(true)}>לפי ממוצע למשתתף</button></div>
          </div>
          <ol className="mun-bars" aria-live="polite">
            {two.map((x, i) => <li key={x.n} className={i ? undefined : 'is-1'}><p><b>{i + 1}. {x.n}</b><span><span className="num">{x.ppl}</span> משתתפים, <span className="num">{x.deeds}</span> מעשים</span></p><i aria-hidden="true"><u style={{ transform: `scaleX(${x.v / two[0].v})` }} /></i><em className="num">{fair ? x.v.toFixed(1) : x.v}</em></li>)}
          </ol>
        </div>
      </section>

      <section className="pl-sec" aria-labelledby="mun-r">
        <div className="container">
          <h2 id="mun-r" className="h2 rv">מההחלטה<b>ועד הכיכר.</b></h2>
          <ol className="mun-road">{road.map(([t, d], i) => <li key={t} className="rv"><span className="mun-road__s"><small className="num">{i + 1}</small>{t}</span><p>{d}</p></li>)}</ol>
        </div>
      </section>

      <section className="mun-see" aria-labelledby="mun-s">
        <div className="container">
          <h2 id="mun-s" className="h2 rv">מה העירייה רואה,<b>ומה נשאר בבית הספר.</b></h2>
          <div className="mun-see__g">
            <div><h3>על הלוח של העיר</h3><ul><li><Check aria-hidden="true" />שם המוסד, כפי שהוא בחר</li><li><Check aria-hidden="true" />כמה משתתפים יש לו</li><li><Check aria-hidden="true" />כמה מעשים אושרו</li><li><Check aria-hidden="true" />ההתקדמות של כל העיר</li></ul></div>
            <div><h3>רק אצל המוסד</h3><ul><li><EyeOff aria-hidden="true" /><s>שמות של ילדים</s></li><li><EyeOff aria-hidden="true" /><s>תמונות ותוכן של דיווחים</s></li><li><EyeOff aria-hidden="true" /><s>כיתות וקבוצות</s></li><li><EyeOff aria-hidden="true" /><s>גישה לניהול המבצע</s></li></ul></div>
          </div>
          <p className="mun-see__f rv">כל מוסד מצטרף רק אחרי שאישר מה משותף, ויכול לצאת בכל רגע.</p>
        </div>
      </section>

      <section className="pl-sec" aria-labelledby="mun-c">
        <div className="container">
          <h2 id="mun-c" className="h2 rv">על מה<b>העיר מתגייסת?</b></h2>
          <ul className="mun-cause">{causes.map(([t, d]) => <li key={t} className="rv"><h3>{t}</h3><p>{d}</p></li>)}<li className="rv is-day"><h3><a href="#/for/good-deeds-day">יום המעשים הטובים העירוני</a></h3><p>יום אחד, כל העיר, מספר אחד על המסך בכיכר.</p></li></ul>
        </div>
      </section>

      <section className="mun-pitch" aria-labelledby="mun-p">
        <div className="container mun-pitch__in">
          <div>
            <h2 id="mun-p" className="h2 rv">צריך לשכנע<b>עוד מישהו בעירייה?</b></h2>
            <p className="rv">כתבנו בשבילכם את ההודעה. מעתיקים ושולחים.</p>
          </div>
          <div className="mun-msg">
            <p>{pitch}</p>
            <button type="button" onClick={async () => { if (await copyText(pitch)) { setCopied(true); setTimeout(() => setCopied(false), 2500) } }}>{copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}{copied ? 'הועתק' : 'העתקת ההודעה'}</button>
            <span className="sr-only" role="status">{copied ? 'ההודעה הועתקה' : ''}</span>
          </div>
        </div>
      </section>

      <section className="mun-end" aria-labelledby="mun-e">
        <div className="container">
          <h2 id="mun-e" className="h-display">{city || 'העיר שלכם'}<b>יכולה להתחיל החודש.</b></h2>
          <p>המחיר נקבע לפי מספר המוסדות והמשתתפים. ספרו לנו על העיר, ונחזור עם הצעה.</p>
          <div className="pl-two"><Button href={ask} variant="primary" size="lg">הצעה בוואטסאפ</Button><Button href="#/city?new=1" variant="ghost-light" size="lg" onClick={open}>לבנות טיוטה לבד</Button></div>
        </div>
      </section>
      <Faq items={page.faqs} title={<>שאלות<b>של רשויות.</b></>} />
    </LaunchShell>
  )
}
