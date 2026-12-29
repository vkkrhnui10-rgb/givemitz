/**
 * For cities and regional councils (#/for/municipalities). The organiser types the name of the city, picks who takes part, and sees the
 * city's own board on the real screens; "a draft on your own" opens the real city tool, prefilled. Facts come from features/city (modes,
 * fairness per participant, consent, aggregates only). Numbers are examples.
 */
import { useState } from 'react'
import { Check, Copy, EyeOff } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { copyText } from '../../components/ui/kit'
import { DEMO_CITY_SLUG, cityLink, type CityMode } from '../../api/city'
import { audienceBySlug } from '../../content/audiences'
import { CITY_DRAFT_KEY, CITY_TEMPLATES } from '../../features/city/generatorCity'
import { Faq, Final, Ink, PlacesNav, fmt, waTo } from '../places/shared'
import { Stage } from '../places/Stage'
import { Wow } from '../places/Wow'
import { LaunchShell } from './LaunchShell'

type Mode = 'schools' | 'movements' | 'goal'
const MODES: Record<Mode, { t: string; tpl: string; city: CityMode; units: string[]; d: string }> = {
  schools: { t: 'בין בתי הספר', tpl: 'lib-city-schools', city: 'schools', units: ['בית ספר רמות', 'בית ספר הגפן', 'תלמוד תורה נחלת', 'אולפנת הדר', 'בית ספר אורות', 'בית ספר שקד'], d: 'כל בתי הספר בעיר בתחרות אחת של מעשים טובים, לימוד וחסד.' },
  movements: { t: 'בין תנועות הנוער', tpl: 'lib-city-movements', city: 'movements', units: ['סניף הגבעה', 'סניף הפארק', 'סניף המרכז', 'סניף הנחל', 'סניף הדקל', 'סניף האורן'], d: 'סניפים מכל התנועות בעיר, בחסד, בהתנדבות ובלימוד.' },
  goal: { t: 'כל העיר למטרה אחת', tpl: 'lib-city-goal', city: 'city_goal', units: ['בתי הספר', 'תנועות הנוער', 'בתי הכנסת', 'העמותות', 'הגנים', 'מועדוני הוותיקים'], d: 'בלי תחרות: כל מעשה בכל שכונה מקרב את אותו יעד.' },
}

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
    ['עיר נקייה', 'פינה אחת לכל כיתה או סניף, והתוצאה נראית ברחוב.'],
  ['ביחד בימי חירום', 'כשאי אפשר להתאסף, עדיין אפשר לעשות משהו יחד.'],
]

export function MunicipalityPage() {
  const page = audienceBySlug('municipalities')!
  const [name, setName] = useState('')
  const [mode, setMode] = useState<Mode>('schools')
  const [fair, setFair] = useState(true)
  const [copied, setCopied] = useState(false)
  const city = name.trim(), m = MODES[mode]
  const two = [{ n: 'בית ספר גדול', ppl: 620, deeds: 930 }, { n: 'בית ספר קטן', ppl: 140, deeds: 420 }].map((x) => ({ ...x, v: fair ? x.deeds / x.ppl : x.deeds })).sort((a, b) => b.v - a.v)
  const pitch = `יש לי רעיון ל${city || 'עיר'}: מבצע עירוני אחד של מעשים טובים. בתי הספר ותנועות הנוער משתתפים, כל מוסד מנהל את שלו, ואנחנו רואים את כל העיר על לוח אחד. לא אוספים כסף ולא פרטים אישיים של ילדים. אפשר לראות דוגמה כאן: ${location.origin}/#/cv/${DEMO_CITY_SLUG}`
  const ask = waTo(`היי, אני מ${city || 'רשות ___'} ורוצה לשמוע על מבצע עירוני של מעשים טובים`)
  const open = () => { try { sessionStorage.setItem(CITY_DRAFT_KEY, JSON.stringify({ ...CITY_TEMPLATES[m.tpl], ...(city ? { cityName: city } : {}) })) } catch { /* the form opens empty */ } }

  return (
    <LaunchShell title={page.title} cta="דברו איתנו" ctaHref={ask}>
      <PlacesNav here="city" />
      <section className="pl-hero" aria-labelledby="mu-t">
        <div className="container">
          <h1 id="mu-t" className="pl-hero__t">עיר שלמה מתחרה<b>בלעשות <em>טוב</em></b></h1>
          <p className="pl-hero__p">מבצע עירוני אחד לכל בתי הספר, תנועות הנוער והקהילות. כל מוסד מנהל את שלו, ואתם רואים את כל העיר על לוח אחד.</p>
          <div className="pl-try"><input value={name} maxLength={20} onChange={(e) => setName(e.target.value)} placeholder="איך קוראים לעיר או למועצה?" aria-label="שם העיר או המועצה" autoComplete="off" /><Button href={ask} variant="primary" size="lg">קבלו הצעה</Button></div>
          <div className="pl-tabs" role="group" aria-label="מי משתתף">{(Object.keys(MODES) as Mode[]).map((k) => <button key={k} type="button" aria-pressed={mode === k} onClick={() => setMode(k)}>{MODES[k].t}</button>)}</div>
        </div>
        <Stage open={cityLink.view(DEMO_CITY_SLUG)}
          wide={{ hash: cityLink.view(DEMO_CITY_SLUG), look: { name: city ? `${city} עושה טוב` : 'העיר שלכם עושה טוב', cityName: city || 'העיר שלכם', mode: m.city, unitNames: m.units, description: m.d, messages: [] } }}
          phone={{ name: m.units[0], description: city ? `חלק מהמבצע העירוני של ${city}.` : 'חלק מהמבצע העירוני.', template: 'happy', coverUrl: '', logoUrl: '', groupNames: ['ו׳1', 'ו׳2', 'ה׳3', 'ד׳1'], goalValue: 1467, goal: { label: 'מעשים טובים', target: 2000, bonus: 2500 }, plain: true }} />
      </section>

      <Ink id="mu-r">
        <div className="pl-how__h"><h2 id="mu-r" className="h2 rv">מה זה בעצם?<b>לוח אחד לכל העיר.</b></h2><p>כל בית ספר, סניף או קהילה מקבלים אתר מבצע משלהם. מעליהם העירייה פותחת לוח עירוני שמחבר את כולם, ורואה את כל העיר במספר אחד.</p></div>
        <ol className="pl-steps">{road.map(([t, d], i) => <li key={t}><b className="num">{String(i + 1).padStart(2, '0')}</b><h3>{t}</h3><p>{d}</p></li>)}</ol>
      </Ink>

      <section className="pl-sec wow--paper" aria-labelledby="mu-w"><div className="container"><Wow id="mu-w" group="כל מוסד" /></div></section>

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

      <section className="pl-sec" aria-labelledby="mu-c">
        <div className="container">
          <h2 id="mu-c" className="h2 rv">על מה<b>העיר מתגייסת?</b></h2>
          <ul className="pl-ideas">{causes.map(([t, d]) => <li key={t}><h3>{t}</h3><p>{d}</p></li>)}<li><h3><a href="#/for/good-deeds-day">יום המעשים הטובים העירוני</a></h3><p>יום אחד, כל העיר, מספר אחד על המסך בכיכר.</p></li></ul>
        </div>
      </section>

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
