/**
 * For schools, two pages over the same system. #/schools is the general one: a campaign and a race between classes, any time of the year.
 * #/schools/remote is about learning from home: who was in the lesson, who handed in, who drifted away. The screens are the system's own.
 */
import { pageTitle } from '../../content/pages'
import { useEmergency } from '../../lib/emergency'
import { WAR_HERO, WAR_WHEN, warLook } from '../../content/emergency'
import { useState } from 'react'
import { Check, HandHeart, Target, Trophy } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { brand } from '../../config/brand'
import { planById } from '../../config/plans'
import type { Competition, TaskKind } from '../../domain/app'
import { seedWizard } from '../../lib/seedWizard'
import attendance from '../../assets/img/school/attendance.webp'
import boardPc from '../../assets/img/school/board-pc.webp'
import tasksPc from '../../assets/img/school/tasks-pc.webp'
import teacher from '../../assets/img/school/teacher.webp'
import { Pc, Phone, Rows, Card, type Row } from '../places/Rows'
import { Faq, Final, PlacesNav, waTo } from '../places/shared'
import { QuizShow } from '../../components/quiz/QuizShow'
import { Live } from '../places/Stage'
import { Raise } from '../places/Raise'
import { Wow } from '../places/Wow'
import { LaunchShell } from './LaunchShell'
import { AllQuiz, Praise, When } from '../places/Extras'
import { ClassRoom } from './ClassRoom'
import './schools.css'

const TASKS: [TaskKind, string, number][] = [['torah', 'הכנתי שיעורי בית', 20], ['good-deed', 'עזרתי בבית', 15], ['torah', 'חזרתי על השיעור של היום', 20], ['torah', 'קראתי עשרים דקות', 15], ['good-deed', 'עזרתי לחבר ללמוד', 25], ['quiz', 'חידת היום', 25]]
const DEEDS: [TaskKind, string, number][] = [['good-deed', 'עזרתי בבית', 10], ['volunteer', 'ביקרתי שכן מבוגר', 30], ['good-deed', 'הסברתי לחבר שיעור', 20], ['custom', 'הכנתי חבילה לחייל', 25], ['quiz', 'חידת היום', 25], ['good-deed', 'אמרתי תודה למישהו', 10]]

type Way = 'race' | 'cause' | 'goal'
const WAYS: Record<Way, { i: LucideIcon; t: string; d: string; seed: Competition; look: object }> = {
  race: { i: Trophy, t: 'תחרות נקודות', d: 'כיתה מול כיתה, בלי יעד. מי שצוברת הכי הרבה מנצחת.', seed: 'group', look: { name: 'אליפות הלמידה', description: 'כל שיעור וכל מטלה מוסיפים נקודות לכיתה.', goal: null, taskNames: TASKS } },
  cause: { i: HandHeart, t: 'מעשים טובים למען מטרה', d: 'כל בית הספר מתגייס למשהו חשוב, והכיתות גם מתחרות ביניהן.', seed: 'group', look: { name: 'עושים טוב למען החיילים', description: 'כל מעשה טוב נרשם לזכותם, וכל כיתה מוסיפה את שלה.', goal: { label: 'מעשים טובים', target: 2000, bonus: 2500 }, goalValue: 1467, taskNames: DEEDS } },
  goal: { i: Target, t: 'יעד אחד לכולם', d: 'בלי מנצחים ומפסידים. כל בית הספר מתקדם יחד למספר אחד.', seed: 'none', look: { name: 'אלף שעות קריאה', description: 'כל עשרים דקות של קריאה מקרבות את כולנו.', competition: 'none', goal: { label: 'שעות קריאה', target: 1000 }, goalValue: 684, taskNames: TASKS } },
}

const DAY: Row[] = [
  { when: '8:30', t: 'נוכחות בלחיצה אחת', tone: 'sun', pops: [['אביב', 'סימנתי נוכחות', 5], ['אדל', 'סימנתי נוכחות', 5], '21 מתוך 23 כבר כאן'], d: 'המורה פותחת את הכיתה שלה בטלפון ורואה את כל השמות. מי שהיה בשיעור מסומן, ומי שחסר נשאר לבן מול העיניים.', list: ['"כולם נכחו" מסמן את כל הכיתה', 'צ׳ופר קטן למי שהתאמץ היום', 'מורה רואה רק את הכיתה שלה'], pic: <Phone src={teacher} w={640} h={1385} alt="מסך המורה: רשימת הכיתה, מי נכח בשיעור בזום, וכפתור כולם נכחו" /> },
  { when: '10:00', t: 'מטלות שרוצים להגיש', tone: 'coral', pops: [['נועה', 'הגשתי את המטלה', 20], ['איתי', 'הגשתי את המטלה', 15], 'עוד 40 נקודות לו׳2'], d: 'התלמיד פותח מחשב בבית ורואה בדיוק מה יש היום ומה כל דבר שווה לכיתה. לוחץ "עשיתי!", ואתם מחליטים מה נספר מיד ומה מחכה לאישור.', pic: <Pc src={tasksPc} w={1360} h={850} alt="הדף כפי שתלמיד רואה אותו במחשב בבית: המשימות של היום וכפתור עשיתי" /> },
  { when: '11:00', t: 'חידון חי במקום עוד דף עבודה', tone: 'sky', d: 'המורה מנחה מהמחשב ושומעים אותה, וכל תלמיד עונה מהטלפון בבית. רואים מיד מה הכיתה הבינה, והנקודות נכנסות לתחרות.', pops: ['תמר ענתה ראשונה ⚡', '🎉 ו׳2 עלתה למקום הראשון', '21 כבר ענו'], pic: <QuizShow /> },
  { when: '14:00', t: 'הכיתות מתחרות, גם מרחוק', tone: 'sun', pops: ['🔥 ו׳2 בראש הטבלה', 'עוד 20 נקודות ועוקפים!', 'ה׳2 מתקרבת…'], d: 'כל נקודה מזיזה את הטבלה. פתאום יש סיבה להזכיר לחבר להיכנס לשיעור, כי חסרות לכיתה עוד עשרים נקודות כדי לעקוף.', pic: <Pc src={boardPc} w={1360} h={850} alt="לוח התוצאות בין הכיתות והאזור האישי של התלמידה, במחשב" /> },
  { when: 'ובכל רגע', short: 'תמיד', t: 'ההנהלה רואה את כל בית הספר', tone: 'spark', pops: ['נוכחות היום: 93%', 'ה׳1: ירידה השבוע', 'ו׳2: כולם כאן 👏'], d: 'נוכחות לכל כיתה, היום ובשבעת הימים האחרונים. כיתה שמתחילה לרדת בולטת לעין עוד לפני שהשבוע נגמר.', pic: <Card src={attendance} w={1100} h={568} wide alt="טבלת נוכחות לפי כיתה: נוכחות היום ושבעה ימים אחרונים" /> },
]
const YEAR: Row[] = [
  { when: 'למנהלים ולמנהלות', short: 'הנהלה', t: 'כל בית הספר במסך אחד', tone: 'spark', pops: ['ו׳2: כולם כאן 👏', 'ה׳1: ירידה השבוע', 'נוכחות היום: 93%'], d: 'כיתה שנחלשת בולטת לעין כשעוד אפשר לעזור לה, ולהורים יש משהו טוב לספר.', list: ['נוכחות לכל כיתה, היום ובשבוע האחרון', 'מספר אחד של כל המעשים הטובים', 'רק שם וכיתה, או ראשי תיבות'], pic: <Card src={attendance} w={1100} h={568} wide alt="טבלה לפי כיתה בשבעה הימים האחרונים" /> },
  { when: 'לרכזים ולרכזות', short: 'צוות', t: 'הכל מוכן. נשאר להפעיל.', tone: 'sky', pops: [['נועה', 'עזרתי לחברה', 25], ['איתי', 'קראתי עשרים דקות', 15]], d: 'משימות, ניקוד וקבוצות לפי כיתות מוכנים מהרגע הראשון. כל מורה מסמנת ומאשרת את הכיתה שלה בדקה.', list: ['נוכחות לכל הכיתה בלחיצה אחת', 'מודעות והודעות שנוצרות לבד', 'צ׳ופר למי שהתאמץ, ותעודה לכולם בסוף'], pic: <Phone src={teacher} w={640} h={1385} alt="מסך המורה: רשימת הכיתה וכפתורי אישור וצ׳ופר" /> },
  { when: 'לתלמידים', short: 'תלמידים', t: 'מה עושים היום, ומה זה שווה', tone: 'coral', pops: [['אביב', 'הכנתי שיעורי בית', 10], ['אדל', 'פרק תהילים', 15]], d: 'נכנסים מהטלפון או מהמחשב, רואים את המשימות של היום ולוחצים "עשיתי!". בלי אפליקציה ובלי סיסמה.', pic: <Pc src={tasksPc} w={1360} h={850} alt="דף המשימות כפי שתלמיד רואה אותו, עם כפתור עשיתי" /> },
  { when: 'לכל הכיתה', short: 'כיתה', t: 'עוד מעשה אחד, ועוקפים', tone: 'sun', pops: ['🔥 ו׳2 בראש הטבלה', 'עוד 20 נקודות ועוקפים!', 'ה׳2 מתקרבת…'], d: 'כולם רואים מי מוביל וכמה חסר. פתאום החברים עצמם מזכירים לעשות עוד משימה אחת.', pic: <Pc src={boardPc} w={1360} h={850} alt="לוח התוצאות בין הכיתות והאזור האישי של תלמידה" /> },
]
const RAISE: [string, string][] = [['נועה', 'נכנסה לשיעור'], ['איתי', 'עזר לאמא'], ['תמר', 'אמרה פרק תהילים'], ['יואב', 'התקשר לסבא'], ['שירה', 'הסבירה לחברה שיעור']]
const ROUTINE: [string, string][] = [['נועה', 'הכינה שיעורי בית'], ['איתי', 'עזר לאמא'], ['תמר', 'חזרה על השיעור'], ['יואב', 'קרא עשרים דקות'], ['שירה', 'הסבירה לחברה שיעור']]
const START: [string, string][] = [
  ['מעלים את רשימת הכיתות', 'קובץ אקסל עם שם וכיתה. ת״ז, טלפון ומייל לא נשלחים בכלל.'],
  ['שולחים קוד לכל כיתה', 'התלמיד מקליד את הקוד ובוחר את השם שלו מהרשימה. בלי מייל ובלי סיסמה.'],
  ['מתחילים מחר בבוקר', 'המשימות כבר מוכנות. משנים מה שרוצים.'],
]
const asks: [string, string][] = [
  ['אילו פרטים נאספים על התלמידים?', 'שם וכיתה, זה הכל. בדף הציבורי אפשר להציג ראשי תיבות, או להסתיר שמות לגמרי.'],
  ['ואם תלמיד מדווח על משהו שלא קרה?', 'בכל משימה אתם בוחרים: המורה מסמנת, התלמיד מדווח, או שהדיווח מחכה לאישור.'],
  ['כמה עבודה זה למורה?', 'דקה לנוכחות, ועוד דקה לאשר את כל המטלות יחד. את החישובים המערכת עושה לבד.'],
]
const inside = ['מסך מורה עם נוכחות וצ׳ופרים', 'תחרות בין כיתות, יעד, או שניהם', 'חידון חי מרחוק או בכיתה', 'קוד כניסה לכל כיתה', 'נוכחות לפי כיתה להנהלה', 'הודעות מוכנות להורים ותעודה לכל תלמיד']
const faqs: [string, string][] = [
  ['זה מתחבר לזום או לטימס?', 'לא, ולא צריך. השיעור מתקיים איפה שאתם רגילים. המורה מסמנת מי נכח, או שהתלמידים מדווחים בעצמם.'],
  ['ומה עם תלמידים בלי טלפון?', 'נכנסים מכל מחשב. כמה אחים יכולים להשתמש באותו מכשיר, כל אחד בפרופיל שלו.'],
  ['אפשר בלי תחרות בין כיתות?', 'כן. בוחרים יעד אחד לכל בית הספר, וכולם מתקדמים אליו יחד בלי דירוג.'],
  ['צריך אישור הורים?', 'זה תלוי בנהלים של בית הספר. מומלץ לעדכן את ההורים לפני שהמבצע יוצא לדרך.'],
  ['כמה זמן לוקח להקים?', 'שאלון קצר של כמה דקות, ואתם בפנים. את רשימת הכיתות מעלים מאקסל.'],
  ['יש לנו יותר מ־350 תלמידים. מתאים?', 'כן. עד 350 תלמידים יש מסלול במחיר קבוע, ומעל זה קובעים איתנו מחיר לפי מספר התלמידים. כתבו לנו כמה אתם, ונחזור עם הצעה.'],
  ['יש לנו כמה בתי ספר ברשת. אפשר?', 'כן. בשביל זה יש מסלול ארגוני עם כמה קמפיינים במקביל וליווי. דברו איתנו.'],
]

export function SchoolsPage({ remote = false }: { remote?: boolean }) {
  const [name, setName] = useState('')
  const [way, setWay] = useState<Way>('race')
  const ext = planById('extended'), school = name.trim()
  const war = useEmergency(), hw = remote ? WAR_HERO.remote : WAR_HERO.schools
  const open = () => seedWizard({ orgKind: 'school', name: school ? `המבצע של ${school}` : '', competition: WAYS[way].seed, focus: way === 'cause' ? 'chesed' : 'learn' })
  const hero = { ...WAYS.race.look, name: school ? `${remote ? 'לומדים מהבית' : 'ליגת הכיתות'} · ${school}` : remote ? 'לומדים מהבית' : 'ליגת הכיתות', template: 'happy', coverUrl: '', logoUrl: '', groupNames: ['ו׳1', 'ו׳2', 'ה׳1', 'ה׳2'], plain: true, calm: true, ...(war ? warLook(school ? `${school} לניצחון` : 'בית הספר לניצחון', war) : {}) }
  const go = <Button href={brand.startHref} variant="primary" size="lg" onClick={open}>פתחו קמפיין בחינם</Button>

  return (
    <LaunchShell title={remote ? 'למידה מרחוק עם GiveMitz: נוכחות, מטלות וחידון חי' : pageTitle('schools')} cta="פתחו קמפיין בחינם">
      <PlacesNav here="schools" />
      <section className="sc-hero" aria-labelledby="sc-t">
        <div className="container sc-hero__in">
          <div>
            {war ? <><h1 id="sc-t">{hw.a}<b>{hw.b}</b></h1><p>{hw.p}</p></> : remote
              ? <><p className="sc-hero__for">למנהלים ולרכזות</p><h1 id="sc-t">לומדים מהבית.<b>וכל הכיתה רוצה להיכנס.</b></h1><p>במקום לרדוף אחרי מי שחסר, נותנים לו סיבה: כל שיעור, כל מטלה וכל מעשה טוב מקדמים את הכיתה, והחברים עצמם קוראים לו להצטרף.</p></>
              : <><p className="sc-hero__for">למנהלים ולרכזות</p><h1 id="sc-t">קמפיין גיוס, בלי כסף.<b>מגייסים בית ספר שלם לעשות טוב.</b></h1><p>שיעורי בית, חזרה על הלימוד, עזרה בבית ומעשים טובים: הכל נספר. כיתה מול כיתה, המספר עולה מול כולם, ופתאום יש רצון לעשות עוד משימה.</p></>}
            <Raise start={remote ? 684 : 1467} goal={remote ? 1000 : 2000} unit={remote ? 'שיעורים, מטלות ומעשים' : undefined} who={remote ? RAISE : ROUTINE} />
            <div className="pl-try"><input value={name} maxLength={24} onChange={(e) => setName(e.target.value)} placeholder="איך קוראים לבית הספר?" aria-label="שם בית הספר" autoComplete="off" />{go}</div>
            <ul className="sc-hero__s"><li><Check aria-hidden="true" />עד 10 משתתפים בחינם</li><li><Check aria-hidden="true" />בלי אפליקציה</li><li><Check aria-hidden="true" />רק שם וכיתה</li></ul>
          </div>
          <div className="sc-hero__p">
            <div className="dv-pc"><span aria-hidden="true"><i /><i /><i /></span><div className="sc-live sc-live--pc"><Live src={`${window.location.pathname}?stage=shp#/c/demo`} width={1280} title="דף הבית של הקמפיין במחשב, לדוגמה" look={hero} /></div></div>
            <div className="dv-ph"><div className="sc-live sc-live--ph"><Live src={`${window.location.pathname}?stage=shm#/c/demo`} width={390} title="דף הבית של הקמפיין בטלפון, לדוגמה" look={hero} /></div></div>
          </div>
        </div>
      </section>

      {!remote && <>
      <section className="sc-on" aria-labelledby="sc-on">
        <div className="container sc-on__in">
          <div>
            <h2 id="sc-on" className="h2 rv">גם אחרי הצלצול<b>ממשיכים.</b></h2>
            <p>ביום רגיל לגמרי, ילד חוזר הביתה ויש לו סיבה לפתוח את המחברת: כל משימה שהוא עושה מקדמת את הכיתה שלו, והוא רואה את זה מיד.</p>
            <ul>
              <li><b>שיעורי בית</b>מכינים, לוחצים "עשיתי" והטבלה זזה.</li>
              <li><b>חוזרים על הלימוד</b>עוד פעם אחת בבית שווה נקודות לכיתה.</li>
              <li><b>עוזרים בבית</b>להורים, לאחים ולסבתא בטלפון.</li>
            </ul>
          </div>
          <ClassRoom />
        </div>
      </section>

      <section className="sc-on sc-on--home" aria-labelledby="sc-home">
        <div className="container sc-on__in">
          <div>
            <h2 id="sc-home" className="h2 rv">ובמלחמה או בלמידה מרחוק<b>מסכים כבויים נדלקים.</b></h2>
            <p>ילד שיושב לבד בבית לא צריך עוד תזכורת. הוא צריך להרגיש שמחכים לו. כשכל כניסה וכל מעשה טוב מקדמים את הכיתה, החברים עצמם קוראים לו להצטרף.</p>
            <ul>
              <li><b>נכנסים לזום</b>כי כל נוכחות מזיזה את הטבלה.</li>
              <li><b>מחזקים את העם</b>תהילים ולימוד, של כל בית הספר יחד.</li>
            </ul>
            <p><a href="#/schools/remote">לדף הלמידה מרחוק</a></p>
          </div>
          <ClassRoom home />
        </div>
      </section>
      </>}

      <section className="pl-sec" aria-labelledby="sc-d">
        <div className="container">
          {remote
            ? <div className="pl-how__h sc-h"><h2 id="sc-d" className="h2 rv">יום אחד של למידה מרחוק,<b>מהבוקר עד הערב.</b></h2><p>במקום לרדוף אחרי תלמידים בוואטסאפ, הכל קורה במקום אחד: אצל התלמיד, אצל המורה ואצל ההנהלה.</p></div>
            : <div className="pl-how__h sc-h"><h2 id="sc-d" className="h2 rv">מבצע אחד,<b>וכל אחד מקבל את שלו.</b></h2><p>ההנהלה רואה, הצוות מפעיל בלי מאמץ, והתלמידים רוצים להיכנס.</p></div>}
          <Rows items={remote ? DAY : YEAR} />
          <div className="pl-next"><p>{remote ? 'מחר בבוקר זה יכול לעבוד אצלכם.' : 'רוצים לראות איך זה ייראה אצלכם?'}</p><div className="sc-next">{go}<a href={waTo(`היי, אני מ${school || 'בית ספר ___'}, ורוצה לראות איך המבצע עובד אצלנו`)}>הדגמה קצרה בוואטסאפ</a></div></div>
          {remote && <p className="sc-other">מחפשים תחרות כיתות רגילה, בבית הספר? <a href="#/schools">לדף הכללי לבתי ספר</a></p>}
        </div>
      </section>

      {!remote && <AllQuiz id="sc-q" title="באמצע הקמפיין:" strong="חידון של כל בית הספר." text="ערב אחד שבו כל הכיתות באותו חדר, גם כשכל תלמיד בבית שלו. את השאלות אתם כותבים, על החומר, על החג או על בית הספר." />}

      {!remote && <>
      <section className="pl-white" aria-labelledby="sc-f">
        <div className="container">
          <h2 id="sc-f" className="h2 rv">שלוש דרכים<b>להפעיל את בית הספר.</b></h2>
          <div className="sc-ways">
            <div role="group" aria-label="סוג המבצע">{(Object.keys(WAYS) as Way[]).map((k) => { const x = WAYS[k]; return <button key={k} type="button" aria-pressed={k === way} onClick={() => setWay(k)}><x.i aria-hidden="true" /><span><b>{x.t}</b><small>{x.d}</small></span></button> })}</div>
            <div className="sc-ways__p"><div><Live src={`${window.location.pathname}?stage=sc#/c/demo`} width={390} title="דף המבצע בטלפון, לדוגמה" look={{ template: 'happy', coverUrl: '', logoUrl: '', groupNames: ['ו׳1', 'ו׳2', 'ה׳1', 'ה׳2'], plain: true, calm: true, ...WAYS[way].look }} /></div></div>
          </div>
          <p className="sc-ways__n">זה הדף האמיתי. המספרים לדוגמה. <a href="#/c/demo">להיכנס ולנסות</a></p>
        </div>
      </section>

      </>}
      <section className="pl-sec" aria-labelledby="sc-w"><div className="container"><Wow id="sc-w" group="הכיתה" first={['box', 'studio', 'me']} hide={['tv', 'quiz']} /></div></section>

      <Praise />

      {!remote && <When id="sc-when" items={war ? WAR_WHEN : [
        ['בשבוע חסד', 'כל כיתה אוספת מעשים טובים, לניקוד או למען מטרה.'],
        ['לפני חג', 'כמה ימים של אווירה בבית הספר, עם משהו לעשות גם בבית.'],
        ['בחופשה', 'הקשר עם התלמידים נשאר גם כשאין שיעורים.'],
        ['בזמן מלחמה', 'תהילים ומעשים טובים לחיזוק העם ולהצלחה במלחמה, גם כל אחד מהבית.'],
        ['לזכר או לרפואה', 'מעשים טובים לשם אדם יקר מקהילת בית הספר.'],
        ['בלמידה מרחוק', 'נוכחות, משימות וחידון חי, ודרך לדעת מי באמת איתנו.'],
      ]} />}

      <section className="pl-sec" aria-labelledby="sc-s">
        <div className="container">
          <h2 id="sc-s" className="h2 rv">מתחילים<b>בשלושה צעדים.</b></h2>
          <ol className="pl-road pl-road--3 sc-steps">{START.map(([t, d], i) => <li key={t}><b className="num">{i + 1}</b><h3>{t}</h3><p>{d}</p></li>)}</ol>
        </div>
      </section>

      <section className="pl-sec" aria-labelledby="sc-p">
        <div className="container">
          <h2 id="sc-p" className="h2 rv">מבצע אחד,<b>תשלום אחד.</b></h2>
          <div className="pl-price">
            <div className="pl-price__n"><b className="num">₪{ext.price}</b><p>לכל המבצע, עד <span className="num">{ext.participants}</span> תלמידים, עד 30 ימים. בלי מנוי ובלי חידוש אוטומטי.</p><Button href={brand.startHref} variant="primary" size="lg" onClick={open}>{school ? `פתחו מבצע ל${school}` : 'פתחו מבצע לבית הספר'}</Button></div>
            <div><p className="pl-inc">מה כלול, בלי תוספת תשלום</p><ul>{inside.map((x) => <li key={x}><Check aria-hidden="true" />{x}</li>)}</ul><a className="pl-a" href="#/pricing">כל המסלולים</a></div>
          </div>
          <dl className="pl-ask">{asks.map(([q, a]) => <div key={q}><dt>{q}</dt><dd>{a}</dd></div>)}</dl>
        </div>
      </section>
      <div className="pl-gap" />
      <Faq items={faqs} />
      <Final t="השבוע הבא" b="יכול להיראות אחרת." p="מתחילים בחינם עם חדר המורים או עם כיתה קטנה, עד 10 משתתפים ל־72 שעות.">
        <Button href={brand.startHref} variant="dark" size="lg" onClick={open}>פתחו קמפיין בחינם</Button>
        <a className="final__link" href={waTo(`היי, אני מ${school || 'בית ספר ___'} ורוצה לשמוע על GiveMitz לבית הספר`)}>שאלה בוואטסאפ</a>
      </Final>
    </LaunchShell>
  )
}
