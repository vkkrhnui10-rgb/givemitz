/**
 * For cities and regional councils (#/for/municipalities). The organiser types the name of the city, picks who takes part, and sees the
 * city's own board on the real screens; "open one yourself" opens the wizard, prefilled. Facts come from features/city (modes,
 * one campaign, the institutions are its groups). Numbers are examples.
 */
import { useEmergency } from '../../lib/emergency'
import { WAR_HERO, WAR_WHEN, warLook } from '../../content/emergency'
import { useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { copyText } from '../../components/ui/kit'
import { audienceBySlug } from '../../content/audiences'
import { Faq, Final, waTo } from '../places/shared'
import { Rows } from '../places/Rows'
import { HeroSide } from '../places/HeroSide'
import { Wow } from '../places/Wow'
import { LaunchShell } from './LaunchShell'
import { Story, When } from '../places/Extras'
import './municipality.css'

type Mode = 'schools' | 'movements' | 'goal'
const MODES: Record<Mode, { t: string; units: string[]; d: string }> = {
  schools: { t: 'בין בתי הספר', units: ['בית ספר רמות', 'בית ספר הגפן', 'תלמוד תורה נחלת', 'אולפנת הדר', 'בית ספר אורות', 'בית ספר שקד'], d: 'כל בתי הספר בעיר בתחרות אחת של מעשים טובים, לימוד וחסד.' },
  movements: { t: 'בין תנועות הנוער', units: ['סניף הגבעה', 'סניף הפארק', 'סניף המרכז', 'סניף הנחל', 'סניף הדקל', 'סניף האורן'], d: 'סניפים מכל התנועות בעיר, בחסד, בהתנדבות ובלימוד.' },
  goal: { t: 'כל העיר למטרה אחת', units: ['בתי הספר', 'תנועות הנוער', 'בתי הכנסת', 'העמותות', 'הגנים', 'מועדוני הוותיקים'], d: 'בלי תחרות: כל מעשה בכל שכונה מקרב את אותו יעד.' },
}

const road: [string, string][] = [
  ['פותחים קמפיין אחד', 'שם העיר, תאריכים ומשימות.'],
  ['מוסיפים את בתי הספר והסניפים', 'כל אחד מהם הוא קבוצה בתוך הקמפיין.'],
  ['שולחים לכל קבוצה קישור', 'הילדים מצטרפים ישר לבית הספר או לסניף שלהם.'],
  ['כל העיר בדף אחד', 'מספר אחד, טבלה של כל הקבוצות ומסך גדול, עד הכרזת המנצחים.'],
]
const gets: [string, string][] = [
  ['כל העיר על מטרה אחת', 'ילדים, נוער ומבוגרים מוסיפים לאותו מספר, וכל מעשה קטן מקרב את כולם ליעד.'],
  ['גיבוש בין כל המוסדות', 'בתי ספר, תנועות נוער וקהילות פועלים על לוח אחד. מתחרים בחברות, ומרגישים שהם חלק מאותה עיר.'],
  ['ערב שיא שמחבר את כולם', 'מסך גדול בכיכר, הכרזה על המנצחים ותעודה לכל מי שהשתתף.'],
]
/** The big screen of the square, built in the page itself: it stands there at once, also where pictures are filtered out. */
const CityTv = () => (
  <div className="mtv" role="img" aria-label="המסך העירוני הגדול: היעד המשותף ובתי הספר המובילים">
    <p>העיר שלנו עושה טוב</p>
    <b className="num">8,412</b>
    <span>מתוך 10,000 מעשים טובים</span>
    <i><i style={{ inlineSize: '84%' }} /></i>
    <ol>{[['בית ספר רמות', '2,310'], ['סניף הגבעה', '1,865'], ['אולפנת הדר', '1,492']].map(([n, v], i) => <li key={n}><em className="num">{i + 1}</em>{n}<b className="num">{v}</b></li>)}</ol>
  </div>
)
const art = [
  <p className="mnw__n" key="n"><b className="num">10,000</b><span>מעשים טובים, היעד של כולנו</span></p>,
  <ul className="mnw__b" key="b">{[['בית ספר רמות', 92], ['סניף הגבעה', 74], ['אולפנת הדר', 58]].map(([n, v]) => <li key={n}><span>{n}</span><i style={{ inlineSize: `${v}%` }} /></li>)}</ul>,
  <div className="mnw__p" key="p">{[2, 1, 3].map((n) => <b key={n} className={`num is-${n}`}>{n}</b>)}</div>,
]

export function MunicipalityPage() {
  const page = audienceBySlug('municipalities')!
  const [name, setName] = useState('')
  const [mode, setMode] = useState<Mode>('schools')
  const [copied, setCopied] = useState(false)
  const city = name.trim(), m = MODES[mode]
  const war = useEmergency()
  const pitch = `יש לי רעיון ל${city || 'עיר'}: קמפיין עירוני אחד של מעשים טובים. בתי הספר ותנועות הנוער משתתפים, כל בית ספר וסניף הוא קבוצה, וכל העיר רואה טבלה אחת. לא אוספים כסף. אפשר לראות דוגמה כאן: ${location.origin}/#/c/demo`
  const ask = waTo(`היי, אני מ${city || 'רשות ___'} ורוצה לשמוע על קמפיין עירוני של מעשים טובים`)

  return (
    <LaunchShell title={page.title} cta="קבלו הצעה" ctaHref={ask}>
      <section className="mh spl" aria-labelledby="mu-t">
        <div className="container">
        <div className="spl__t">
          <h1 id="mu-t">{city ? (war ? `${city},` : city) : war ? WAR_HERO.city.a : 'עיר שלמה'}<b>{war ? WAR_HERO.city.b : 'מגייסת מעשים טובים.'}</b></h1>
          <p>{war ? WAR_HERO.city.p : 'כמו קמפיין גיוס, רק שבמקום כסף כל תושב תורם מעשה. בתי הספר, תנועות הנוער והקהילות מתחרים, והעיר כולה רואה מספר אחד שעולה.'}</p>
          <div className="pl-try"><input value={name} maxLength={20} onChange={(e) => setName(e.target.value)} placeholder="איך קוראים לעיר או למועצה?" aria-label="שם העיר או המועצה" autoComplete="off" /><Button href={ask} variant="primary" size="lg">קבלו הצעה לעיר</Button></div>
          <div className="pl-tabs" role="group" aria-label="מי משתתף">{(Object.keys(MODES) as Mode[]).map((k) => <button key={k} type="button" aria-pressed={mode === k} onClick={() => setMode(k)}>{MODES[k].t}</button>)}</div>
        </div>
        <HeroSide look={war ? { ...warLook(city ? `${city} לניצחון` : 'העיר לניצחון', war), groupNames: m.units } : { name: city ? `${city} עושה טוב` : 'העיר שלנו עושה טוב', description: m.d, groupNames: m.units, template: 'happy', coverUrl: '', logoUrl: '', goalValue: 8412, goal: { label: 'מעשים טובים', target: 10000 } }}
          phone={war ? { ...warLook(city ? `${city} לניצחון` : 'העיר לניצחון', war), groupNames: m.units } : { name: city ? `${city} עושה טוב` : 'העיר שלנו עושה טוב', description: m.d, template: 'happy', coverUrl: '', logoUrl: '', groupNames: m.units, goalValue: 8412, goal: { label: 'מעשים טובים', target: 10000 }, plain: true }} pic={war ? undefined : 'city'} />
        </div>
      </section>

      <section className="pl-sec" aria-labelledby="mu-g">
        <div className="container">
          <h2 id="mu-g" className="h2 rv">כולם עושים טוב יחד,<b>והעיר מתגבשת.</b></h2>
          <ul className="mnw">{gets.map(([t, d], i) => <li key={t}><div className="mnw__a" aria-hidden="true">{art[i]}</div><h3>{t}</h3><p>{d}</p></li>)}</ul>
          <Rows items={[
            { t: 'מסך גדול לכיכר, לאולם או ללובי', tone: 'ink', d: 'מחברים מחשב למסך, והוא מראה את היעד ומתחלף לבד בין כל המוסדות. מתאים גם לטקס הסיום, כשמכריזים מי ניצח.', pic: <CityTv /> },
          ]} />
        </div>
      </section>

      <section className="pl-sec" aria-labelledby="mu-h">
        <div className="container">
          <h2 id="mu-h" className="h2 rv">קמפיין אחד.<b>כל העיר בתוכו.</b></h2>
          <ol className="pl-road">{road.map(([t, d], i) => <li key={t}><b className="num">{i + 1}</b><h3>{t}</h3><p>{d}</p></li>)}</ol>
          <div className="pl-next"><p>{city ? `נבנה יחד הצעה ל${city}.` : 'ספרו לנו על העיר, ונחזור עם הצעה.'}</p><Button href={ask} variant="primary" size="lg">קבלו הצעה בוואטסאפ</Button></div>
        </div>
      </section>

      <When id="mn-when" items={war ? WAR_WHEN : [
        ['ביום המעשים הטובים', 'מאגדים את כל מה שקורה בעיר למספר אחד.'],
        ['ביום העיר', 'כל בית ספר, תנועה ושכונה לוקחים חלק באותה חגיגה.'],
        ['לפני חג', 'קמפיין התנדבות ונתינה שכל העיר רואה.'],
        ['בזמן מלחמה', 'תהילים ומעשים טובים של כל העיר, לחיזוק העם ולהצלחה במלחמה.'],
        ['לזכר', 'קמפיין עירוני לשם אדם או אנשים שהעיר רוצה לזכור.'],
      ]} />
      <Story id="mn-s" a="זה התחיל בקריית מלאכי," b="בסניף אחד שלא יכול היה להיפגש.">שישה שבטים של סניף נוער הגיעו ביחד ליותר מ־21,000 פרקי תהילים, כל אחד מהבית שלו. אותו רעיון עובד גם כשהשבטים הם בתי הספר, התנועות והשכונות של העיר.</Story>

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
      <Final t={city || 'העיר שלכם'} b="יכולה להתחיל החודש." p="המחיר נקבע לפי מספר המשתתפים בכל העיר. ספרו לנו על העיר ונחזור עם הצעה.">
        <Button href={ask} variant="dark" size="lg">קבלו הצעה בוואטסאפ</Button>
        <a className="final__link" href="#/city?new=1">לפתוח קמפיין לבד</a>
      </Final>
    </LaunchShell>
  )
}
