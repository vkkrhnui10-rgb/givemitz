/**
 * For schools: a short sprint with a reason (learning from home, in the middle of the year, a break), not a year-long programme. Picking
 * the reason changes the missions on the real page, the length and the day below. The button opens the wizard with it filled in.
 */
import { useState } from 'react'
import { Check, DoorOpen, House, School } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { brand } from '../../config/brand'
import { planById } from '../../config/plans'
import type { TaskKind } from '../../domain/app'
import { seedWizard } from '../../lib/seedWizard'
import me from '../../assets/img/real/me.webp'
import board from '../../assets/img/real/board.webp'
import flash from '../../assets/img/real/flash.webp'
import quiz from '../../assets/img/quiz/ph-2.webp'
import { Faq, Final, PlacesNav, waTo } from '../places/shared'
import { Live } from '../places/Stage'
import { Wow } from '../places/Wow'
import { LaunchShell } from './LaunchShell'
import './schools.css'

type When = 'home' | 'year' | 'break'
interface Moment { t: string; i: LucideIcon; name: string; long: string; hours: number; why: string; tasks: [TaskKind, string, number][]; goal: string; day: [string, string, string][] }
const MOMENTS: Record<When, Moment> = {
  home: {
    t: 'לומדים מהבית', i: House, name: 'לומדים מרחוק, מתקדמים יחד', long: 'שלושה עד חמישה ימים', hours: 120, goal: 'משימות לימוד',
    why: 'המצלמות כבויות וקשה לדעת מי איתכם. כאן כל שיעור, כל מטלה וכל עזרה לחבר נראים, ומקדמים את הכיתה.',
    tasks: [['event', 'נכנסתי לשיעור בזמן', 10], ['torah', 'הגשתי את המטלה של היום', 20], ['torah', 'קראתי עשרים דקות', 15], ['good-deed', 'עזרתי לחבר להתחבר', 25], ['quiz', 'חידת היום', 25], ['custom', 'סידרתי לי פינת לימוד', 10]],
    day: [['8:30', 'מתחילים את היום יחד', 'כל תלמיד מסמן שנכנס לשיעור, או שהמחנכת מסמנת מי היה. הרצף שלו ממשיך.'], ['11:00', 'חידון חי במקום עוד דף עבודה', 'המורה מנחה מהמחשב, וכל תלמיד עונה מהטלפון בבית.'], ['14:00', 'משימת בזק לשעה', 'קוראים, פותרים, מתקשרים לחבר. מי שמספיק בזמן מקבל יותר.'], ['19:00', 'מי הכיתה של היום?', 'הטבלה נשלחת לקבוצת הכיתה, וכולם יודעים כמה חסר למחר.']],
  },
  year: {
    t: 'באמצע השנה', i: School, name: 'שבועיים של השקעה', long: 'שבוע או שבועיים', hours: 336, goal: 'שעות לימוד ועזרה',
    why: 'לפני מבחנים, אחרי החגים, או סתם כשהמוטיבציה יורדת. מבצע קצר עם התחלה וסוף, שלא נמאס באמצע.',
    tasks: [['torah', 'חזרתי על החומר למבחן', 20], ['torah', 'הכנתי שיעורי בית לבד', 15], ['good-deed', 'הסברתי לחבר משהו קשה', 25], ['group', 'כל הכיתה הגיעה בזמן', 40], ['quiz', 'חידת היום', 25], ['custom', 'קראתי ספר שלם', 30]],
    day: [['8:00', 'המסך במסדרון דולק', 'בדרך לכיתה כולם רואים מי מוביל וכמה חסר ליעד.'], ['10:45', 'חידון חזרה לפני מבחן', 'עשר שאלות, כל הכיתה עונה, ורואים מיד מה עוד לא ברור.'], ['16:00', 'משימת בזק אחרי הצהריים', 'משימה אחת שנפתחת לשעה, ומחזירה לספר גם בבית.'], ['20:00', 'המחנכת מאשרת', 'כמה דיווחים בלחיצה אחת, רק של הכיתה שלה. הניקוד מתעדכן לבד.']],
  },
  break: {
    t: 'בחופשות', i: DoorOpen, name: 'החופשה שלנו שווה', long: 'כל החופשה, או חלק ממנה', hours: 240, goal: 'דברים טובים בחופשה',
    why: 'בית הספר סגור, והקשר עם הכיתה נשאר. קריאה, חזרה קלה, עזרה בבית והתנדבות, כל אחד בקצב שלו.',
    tasks: [['torah', 'קראתי פרק בספר', 15], ['torah', 'פתרתי דף חזרה אחד', 20], ['good-deed', 'עזרתי בבית בלי שביקשו', 10], ['volunteer', 'התנדבתי שעה', 30], ['quiz', 'חידת היום', 25], ['custom', 'למדתי עם אח קטן', 20]],
    day: [['בוקר', 'נכנסים כשנוח', 'אין צלצול. כל אחד בוחר מה הוא עושה היום ומסמן, והרצף האישי נשמר.'], ['צהריים', 'חידון לכל השכבה', 'פעם בשבוע נפגשים לרבע שעה, כל אחד מהבית או מהטיול.'], ['אחר הצהריים', 'משימת בזק', 'משימה מפתיעה שנפתחת לשעה: להתקשר לסבתא, לצאת לקרוא בחוץ.'], ['ערב', 'סיכום קטן', 'רואים מה הכיתה עשתה יחד, גם כשכולם בבתים שונים.']],
  },
}
const PICS: [string, number, number][] = [[me, 620, 816], [quiz, 351, 720], [flash, 330, 526], [board, 620, 882]]

const asks: [string, string][] = [
  ['אילו פרטים נאספים על התלמידים?', 'שם תצוגה וכיתה. בלי מייל, בלי טלפון ובלי סיסמה. בדף הציבורי אפשר להציג ראשי תיבות או להסתיר שמות לגמרי.'],
  ['ואם תלמיד מדווח על משהו שלא קרה?', 'בכל משימה אתם בוחרים: נספרת מיד, או מחכה לאישור המחנכת.'],
  ['כמה עבודה זה למורות?', 'כמה דקות ביום. מחנכת רואה רק את הכיתה שלה, ומאשרת הרבה דיווחים בבת אחת.'],
]
const inside = ['תחרות בין הכיתות ומסך גדול', 'חידון חי מכל טלפון', 'קישור וקוד סריקה לכל כיתה', 'אישור דיווחים לכל מחנכת', 'הודעות מוכנות לקבוצות ההורים', 'תעודה לכל תלמיד ורשימה לאקסל']
const faqs: [string, string][] = [
  ['זה מתחבר לזום או לטימס?', 'לא, ולא צריך. השיעור מתקיים איפה שאתם רגילים. התלמיד מסמן שהיה, או שהמחנכת מסמנת מי נכח.'],
  ['ומה עם תלמידים בלי טלפון?', 'אפשר לדווח ממחשב או מטאבלט אחד בכיתה, כל תלמיד בפרופיל שלו. גם הורים יכולים לדווח.'],
  ['אפשר בלי תחרות בין כיתות?', 'כן. אפשר להציב יעד אחד לכל בית הספר, שכולם מתקדמים אליו יחד בלי דירוג.'],
  ['צריך אישור הורים?', 'זה תלוי בנהלים של בית הספר. מומלץ לעדכן את ההורים לפני שהמבצע יוצא לדרך.'],
  ['כמה זמן לוקח להקים?', 'שאלון קצר של כמה דקות, ואתם בפנים. את רשימת הכיתות אפשר להדביק מאקסל.'],
  ['יש לנו כמה בתי ספר ברשת. אפשר?', 'כן. בשביל זה יש מסלול ארגוני עם כמה קמפיינים במקביל וליווי. דברו איתנו.'],
]

export function SchoolsPage() {
  const [name, setName] = useState('')
  const [when, setWhen] = useState<When>('home')
  const [ok, setOk] = useState(false)
  const ext = planById('extended'), m = MOMENTS[when], school = name.trim()
  const open = () => seedWizard({ orgKind: 'school', name: school ? `${m.name}: ${school}` : m.name, competition: 'group', hours: m.hours })
  const rows: [string, number][] = ok ? [['ו׳2', 418], ['ו׳1', 412], ['ה׳3', 351]] : [['ו׳1', 412], ['ו׳2', 398], ['ה׳3', 351]]

  return (
    <LaunchShell title="מבצע לבית הספר עם GiveMitz: למידה מרחוק, אמצע השנה וחופשות" cta="פתחו מבצע בחינם">
      <PlacesNav here="schools" />
      <section className="sc-hero" aria-labelledby="sc-t">
        <div className="container sc-hero__in">
          <div>
            <h1 id="sc-t">מבצע קצר<b>שמחזיר אותם ללמוד</b></h1>
            <p>כמה ימים, סיבה טובה אחת, וכל כיתה מתחרה. מהבית, מהכיתה או מהחופשה.</p>
            <div className="sc-when" role="group" aria-label="מתי המבצע">{(Object.keys(MOMENTS) as When[]).map((k) => { const x = MOMENTS[k]; return <button key={k} type="button" aria-pressed={k === when} onClick={() => setWhen(k)}><x.i aria-hidden="true" /><span><b>{x.t}</b><small>{x.long}</small></span></button> })}</div>
            <div className="pl-try"><input value={name} maxLength={24} onChange={(e) => setName(e.target.value)} placeholder="איך קוראים לבית הספר?" aria-label="שם בית הספר" autoComplete="off" /><Button href={brand.startHref} variant="dark" size="lg" onClick={open}>פתחו מבצע בחינם</Button></div>
            <p className="sc-hero__s">עד 10 משתתפים בחינם. בלי אפליקציה ובלי פרטים של תלמידים.</p>
          </div>
          <div className="sc-ph">
            <div className="sc-ph__b" inert><div><Live src={`${window.location.pathname}?stage=sc#/c/demo`} at="#cp-tasks" width={390} title="המשימות בדף המבצע, לדוגמה" look={{ name: school ? `${school}: ${m.name}` : m.name, description: m.why, template: 'happy', coverUrl: '', logoUrl: '', groupNames: ['ו׳1', 'ו׳2', 'ה׳3', 'ד׳1'], taskNames: m.tasks, goalValue: 1467, goal: { label: m.goal, target: 2000, bonus: 2500 }, plain: true }} /></div></div>
            <p>הדף האמיתי. המספרים לדוגמה. <a href="#/c/demo">להיכנס ולנסות</a></p>
          </div>
        </div>
      </section>

      <section className="sc-day" aria-labelledby="sc-d">
        <div className="container">
          <div className="sc-day__h"><h2 id="sc-d" className="h2">כך נראה יום אחד<b>{when === 'home' ? 'כשלומדים מהבית.' : when === 'year' ? 'באמצע השנה.' : 'בחופשה.'}</b></h2><p>{m.why}</p></div>
          <ol key={when}>{m.day.map(([h, t, d], i) => <li key={h}><div className="sc-day__p"><img src={PICS[i][0]} width={PICS[i][1]} height={PICS[i][2]} alt="" loading="lazy" decoding="async" /></div><time>{h}</time><h3>{t}</h3><p>{d}</p></li>)}</ol>
        </div>
      </section>

      <section className="pl-sec" aria-labelledby="sc-w"><div className="container"><Wow id="sc-w" group="הכיתה" first={['quiz', 'race']} /></div></section>

      <section className="pl-sec" aria-labelledby="sc-j">
        <div className="container sc-try">
          <div>
            <h2 id="sc-j" className="h2 rv">נסו להיות<b>המחנכת.</b></h2>
            <p>נועם מ־ו׳2 דיווח. אשרו לו, וראו מה קורה לכיתה.</p>
            <div className="sc-try__r"><p><b>נועם, ו׳2</b><span>הסברתי לחבר את התרגיל בשברים</span></p><button type="button" onClick={() => setOk((x) => !x)} aria-pressed={ok}><Check aria-hidden="true" /> {ok ? 'אושר' : 'אישור'}</button></div>
          </div>
          <div className="sc-try__s" role="status"><p>{ok ? 'ו׳2 עברו להוביל!' : 'חסרות 14 נקודות כדי לעקוף'}</p>{rows.map(([c, n], i) => <div key={c} className={c === 'ו׳2' ? 'is-us' : undefined}><span className="num">{i + 1}</span><b>{c}</b><i aria-hidden="true"><u style={{ transform: `scaleX(${n / 430})` }} /></i><span className="num">{n}</span></div>)}</div>
        </div>
      </section>

      <section className="pl-sec" aria-labelledby="sc-p">
        <div className="container">
          <h2 id="sc-p" className="h2 rv">מבצע אחד,<b>תשלום אחד.</b></h2>
          <div className="pl-price">
            <div className="pl-price__n"><b className="num">₪{ext.price}</b><p>לכל המבצע, עד <span className="num">{ext.participants}</span> תלמידים, עד 30 ימים. בלי מנוי ובלי חידוש אוטומטי.</p><Button href={brand.startHref} variant="primary" size="lg" onClick={open}>{school ? `פתחו מבצע ל${school}` : 'פתחו מבצע לבית הספר'}</Button></div>
            <div><p className="pl-inc">מה כלול, בלי תוספת תשלום</p><ul>{inside.map((x) => <li key={x}><Check aria-hidden="true" />{x}</li>)}</ul><a className="pl-a" href="#/pricing">כל המסלולים</a></div>
          </div>
          <dl className="sc-ask">{asks.map(([q, a]) => <div key={q}><dt>{q}</dt><dd>{a}</dd></div>)}</dl>
        </div>
      </section>
      <div className="pl-gap" />
      <Faq items={faqs} />
      <Final t="השבוע הבא" b="יכול להיות השבוע שלכם." p="מתחילים בחינם עם חדר המורים או עם כיתה קטנה, עד 10 משתתפים ל־72 שעות.">
        <Button href={brand.startHref} variant="dark" size="lg" onClick={open}>פתחו מבצע בחינם</Button>
        <a className="final__link" href={waTo(`היי, אני מ${school || 'בית ספר ___'} ורוצה לשמוע על מבצע לבית הספר`)}>שאלה בוואטסאפ</a>
      </Final>
    </LaunchShell>
  )
}
