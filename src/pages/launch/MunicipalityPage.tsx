/**
 * For cities and regional councils (#/for/municipalities). The organiser types the name of the city, picks who takes part, and sees the
 * city's own board on the real screens; "a draft on your own" opens the real city tool, prefilled. Facts come from features/city (modes,
 * fairness per participant, consent, aggregates only). Numbers are examples.
 */
import { useState } from 'react'
import { Check, Copy, EyeOff, Lightbulb } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { copyText } from '../../components/ui/kit'
import { DEMO_CITY_SLUG, cityLink, type CityMode } from '../../api/city'
import { audienceBySlug } from '../../content/audiences'
import { CITY_DRAFT_KEY, CITY_TEMPLATES } from '../../features/city/generatorCity'
import { Faq, Final, PlacesNav, fmt, waTo } from '../places/shared'
import { Stage } from '../places/Stage'
import { Wow } from '../places/Wow'
import { Skyline, type House } from '../../features/city/Skyline'
import { LaunchShell } from './LaunchShell'
import './municipality.css'

type Mode = 'schools' | 'movements' | 'goal'
const MODES: Record<Mode, { t: string; tpl: string; city: CityMode; units: string[]; d: string }> = {
  schools: { t: 'בין בתי הספר', tpl: 'lib-city-schools', city: 'schools', units: ['בית ספר רמות', 'בית ספר הגפן', 'תלמוד תורה נחלת', 'אולפנת הדר', 'בית ספר אורות', 'בית ספר שקד'], d: 'כל בתי הספר בעיר בתחרות אחת של מעשים טובים, לימוד וחסד.' },
  movements: { t: 'בין תנועות הנוער', tpl: 'lib-city-movements', city: 'movements', units: ['סניף הגבעה', 'סניף הפארק', 'סניף המרכז', 'סניף הנחל', 'סניף הדקל', 'סניף האורן'], d: 'סניפים מכל התנועות בעיר, בחסד, בהתנדבות ובלימוד.' },
  goal: { t: 'כל העיר למטרה אחת', tpl: 'lib-city-goal', city: 'city_goal', units: ['בתי הספר', 'תנועות הנוער', 'בתי הכנסת', 'העמותות', 'הגנים', 'מועדוני הוותיקים'], d: 'בלי תחרות: כל מעשה בכל שכונה מקרב את אותו יעד.' },
}

const road: [string, string][] = [
  ['פותחים מבצע עירוני', 'שם, תאריכים ומי משתתף. טופס אחד.'],
  ['שולחים קוד לכל מוסד', 'בית הספר או הסניף מתחבר, ומאשר בדיוק מה הוא משתף.'],
  ['כל מוסד רץ לבד', 'המשימות, הצוות והאישורים נשארים אצלו. אין לעירייה עוד עבודה.'],
  ['העיר נדלקת', 'דף עירוני אחד, ומסך גדול לכיכר, לאולם או ללובי.'],
]
/** The street on this page: example institutions, and one more window for every press. */
const PEOPLE = [260, 175, 318, 412, 94, 520]

export function MunicipalityPage() {
  const page = audienceBySlug('municipalities')!
  const [name, setName] = useState('')
  const [mode, setMode] = useState<Mode>('schools')
  const [fair, setFair] = useState(true)
  const [copied, setCopied] = useState(false)
  const [deeds, setDeeds] = useState(0)
  const city = name.trim(), m = MODES[mode]
  // every press lights one more window: the houses take turns, and one that is full passes its turn on
  const got = [1, .82, .7, .55, .5, .4]
  for (let i = 0, at = 1; i < deeds && got.some((x) => x < 1); at = (at + 1) % got.length) if (got[at] < 1) { got[at] = Math.min(1, got[at] + .05); i++ }
  const houses = m.units.map((n, i): House => ({ key: n, name: n, kind: mode === 'schools' ? 'school' : mode === 'movements' ? 'movement' : i === 0 ? 'school' : i === 1 ? 'movement' : 'other', people: PEOPLE[i], light: got[i], rank: mode === 'goal' ? null : got.filter((x) => x > got[i]).length + 1, value: fmt(Math.round(got[i] * 940)) }))
  const two = [{ n: 'בית ספר גדול', ppl: 620, deeds: 930 }, { n: 'בית ספר קטן', ppl: 140, deeds: 420 }].map((x) => ({ ...x, v: fair ? x.deeds / x.ppl : x.deeds })).sort((a, b) => b.v - a.v)
  const pitch = `יש לי רעיון ל${city || 'עיר'}: מבצע עירוני אחד של מעשים טובים. בתי הספר ותנועות הנוער משתתפים, כל מוסד מנהל את שלו, ואנחנו רואים את כל העיר על לוח אחד. לא אוספים כסף ולא פרטים אישיים של ילדים. אפשר לראות דוגמה כאן: ${location.origin}/#/cv/${DEMO_CITY_SLUG}`
  const ask = waTo(`היי, אני מ${city || 'רשות ___'} ורוצה לשמוע על מבצע עירוני של מעשים טובים`)
  const open = () => { try { sessionStorage.setItem(CITY_DRAFT_KEY, JSON.stringify({ ...CITY_TEMPLATES[m.tpl], ...(city ? { cityName: city } : {}) })) } catch { /* the form opens empty */ } }

  return (
    <LaunchShell title={page.title} cta="דברו איתנו" ctaHref={ask}>
      <PlacesNav here="city" />
      <section className="mh" aria-labelledby="mu-t">
        <div className="container">
          <h1 id="mu-t">{city ? <>{city}<b>נדלקת ממעשים טובים</b></> : <>עיר שלמה<b>נדלקת ממעשים טובים</b></>}</h1>
          <p>מבצע עירוני אחד לכל בתי הספר, תנועות הנוער והקהילות. כל מעשה מדליק חלון, וכל העיר רואה.</p>
          <div className="pl-try"><input value={name} maxLength={20} onChange={(e) => setName(e.target.value)} placeholder="איך קוראים לעיר או למועצה?" aria-label="שם העיר או המועצה" autoComplete="off" /><Button href={ask} variant="primary" size="lg">קבלו הצעה לעיר</Button></div>
          <div className="pl-tabs" role="group" aria-label="מי משתתף">{(Object.keys(MODES) as Mode[]).map((k) => <button key={k} type="button" aria-pressed={mode === k} onClick={() => setMode(k)}>{MODES[k].t}</button>)}</div>
          <p className="mh__do"><button type="button" onClick={() => setDeeds((x) => x + 1)}><Lightbulb aria-hidden="true" /> להדליק חלון</button><span role="status">{deeds ? `הדלקתם ${deeds === 1 ? 'חלון אחד' : `${deeds} חלונות`}` : 'נסו. ככה זה מרגיש.'}</span></p>
        </div>
        <Skyline key={mode} houses={houses} goal={mode === 'goal'} label="מוסדות לדוגמה. בכל בניין דולקים יותר חלונות ככל שעשו יותר" />
      </section>

      <section className="mp" aria-labelledby="mu-g">
        <div className="container">
          <div className="pl-how__h"><h2 id="mu-g" className="h2 rv">הדף של העיר,<b>לא עוד דף קמפיין.</b></h2><p>שם העיר למעלה, כל המוסדות ברחוב אחד, היעד העירוני ולוח מודעות. ומתחת, לכל מוסד יש אתר מבצע משלו.</p></div>
          <Stage open={cityLink.view(DEMO_CITY_SLUG)}
            wide={{ hash: cityLink.view(DEMO_CITY_SLUG), look: { name: city ? `${city} עושה טוב` : 'העיר שלנו עושה טוב', cityName: city || 'העיר שלכם', mode: m.city, unitNames: m.units, description: m.d } }}
            phone={{ name: m.units[0], description: city ? `חלק מהמבצע העירוני של ${city}.` : 'חלק מהמבצע העירוני.', template: 'happy', coverUrl: '', logoUrl: '', groupNames: ['ו׳1', 'ו׳2', 'ה׳3', 'ד׳1'], goalValue: 1467, goal: { label: 'מעשים טובים', target: 2000, bonus: 2500 }, plain: true }} />
          <ol className="mp__road">{road.map(([t, d], i) => <li key={t}><b className="num">{i + 1}</b><h3>{t}</h3><p>{d}</p></li>)}</ol>
        </div>
      </section>

      <section className="pl-sec mun-fair" aria-labelledby="mu-f">
        <div className="container pl-split">
          <div>
            <h2 id="mu-f" className="h2 rv">גם בית ספר קטן<b>יכול לנצח.</b></h2>
            <p className="is-t">כשסופרים רק סך הכול, הגדולים מנצחים עוד לפני שהתחילו. לכן אפשר לדרג לפי ממוצע למשתתף, ולקבוע כמה משתתפים צריך כדי להיכנס לטבלה.</p>
            <div className="pl-tabs" role="group" aria-label="איך מדרגים"><button type="button" aria-pressed={!fair} onClick={() => setFair(false)}>לפי סך הכול</button><button type="button" aria-pressed={fair} onClick={() => setFair(true)}>לפי ממוצע למשתתף</button></div>
          </div>
          <ol className="mun-bars" aria-live="polite">{two.map((x, i) => <li key={x.n} className={i ? undefined : 'is-1'}><p><b>{i + 1}. {x.n}</b><span><span className="num">{x.ppl}</span> משתתפים, <span className="num">{x.deeds}</span> מעשים</span></p><i aria-hidden="true"><u style={{ transform: `scaleX(${x.v / two[0].v})` }} /></i><em className="num">{fmt(x.v, fair ? 1 : 0)}</em></li>)}</ol>
        </div>
      </section>

      <section className="pl-white" aria-labelledby="mu-s">
        <div className="container">
          <h2 id="mu-s" className="h2 rv">מה העירייה רואה,<b>ומה נשאר בבית הספר.</b></h2>
          <div className="mun-see">
            <div><h3>על הלוח של העיר</h3><ul>{['שם המוסד, כפי שהוא בחר', 'כמה משתתפים יש לו', 'כמה מעשים אושרו', 'ההתקדמות של כל העיר'].map((x) => <li key={x}><Check aria-hidden="true" />{x}</li>)}</ul></div>
            <div><h3>רק אצל המוסד</h3><ul>{['שמות של ילדים', 'תמונות ותוכן של דיווחים', 'כיתות וקבוצות', 'גישה לניהול המבצע'].map((x) => <li key={x}><EyeOff aria-hidden="true" />{x}</li>)}</ul></div>
          </div>
        </div>
      </section>

      <section className="pl-sec" aria-labelledby="mu-w"><div className="container"><Wow id="mu-w" group="כל מוסד" first={['tv', 'race']} /></div></section>

      <section className="pl-sec" aria-labelledby="mu-p">
        <div className="container pl-split">
          <h2 id="mu-p" className="h2 rv">צריך לשכנע עוד<b>מישהו בעירייה?</b></h2>
          <div className="pl-msg">
            <p>{pitch}</p>
            <button type="button" onClick={async () => { if (await copyText(pitch)) { setCopied(true); setTimeout(() => setCopied(false), 2500) } }}>{copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}{copied ? 'הועתק' : 'העתקת ההודעה'}</button>
            <span className="sr-only" role="status">{copied ? 'ההודעה הועתקה' : ''}</span>
          </div>
        </div>
      </section>
      <div className="pl-gap" />
      <Faq items={page.faqs} />
      <Final t={city || 'העיר שלכם'} b="יכולה להתחיל החודש." p="המחיר נקבע לפי מספר המוסדות והמשתתפים. ספרו לנו על העיר ונחזור עם הצעה.">
        <Button href={ask} variant="dark" size="lg">קבלו הצעה בוואטסאפ</Button>
        <a className="final__link" href="#/city?new=1" onClick={open}>לבנות טיוטה לבד</a>
        <a className="final__link" href={cityLink.view(DEMO_CITY_SLUG)}>לוח עירוני לדוגמה</a>
      </Final>
    </LaunchShell>
  )
}
