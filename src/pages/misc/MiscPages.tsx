import { GOOGLE } from '../../config/live'
import { useState } from 'react'
import { GoogleMark } from '../../components/ui/Logo'
import { ArrowLeft, BookOpen, Compass, MessageCircle, Phone } from 'lucide-react'
import { LaunchShell } from '../launch/LaunchShell'
import { brand } from '../../config/brand'
import { business } from '../../config/business'
import { api } from '../../api'
import { AppBar } from '../../components/app/common'
import { Banner, Btn, StateScreen } from '../../components/ui/kit'
import { errorText } from '../../lib/errors'
import { afterLogin, clearAfterLogin } from '../../lib/afterLogin'
import { CATS, type Cat, type Guide } from './guides'
import { GUIDE_SHOTS } from './guideShots'
import './misc.css'

export function NotFoundPage() {
  return <StateScreen icon={<Compass />} title="הדף הזה לא קיים" actions={<><Btn variant="dark" href="#">לדף הבית</Btn><Btn variant="ghost" href="#/help">מרכז העזרה</Btn></>}>אולי הקישור שגוי או שהדף הועבר. בואו נחזור למקום מוכר.</StateScreen>
}

export function LoginPage() {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  // One-shot return path set by in-app flows (e.g. team invite). Only internal hash routes are honoured.
  const back = afterLogin() ?? '#/campaigns'
  const done = () => { clearAfterLogin(); window.location.hash = back }
  return (
    <div className="mx">
      <AppBar><Btn size="sm" variant="ghost" href="#/start">פתיחת קמפיין</Btn></AppBar>
      <main className="mx__auth">
        <div className="ui-card mx__card">
          <h1>שמחים שחזרתם</h1>
          <p className="mx__sub">התחברו כדי לנהל את הקמפיינים שלכם.</p>
          {GOOGLE && <>
          <Btn variant="ghost" size="lg" block onClick={async () => { setErr(''); try { await api.auth.signInWithGoogle(back); done() } catch (x) { setErr(errorText(x)) } }}><GoogleMark /> התחברות עם Google</Btn>
          <div className="st__or">או</div>
          </>}
          <form className="ui-stack" onSubmit={async (e) => { e.preventDefault(); setBusy(true); setErr(''); const f = new FormData(e.currentTarget); try { await api.auth.signInWithEmail(String(f.get('email')), String(f.get('pw'))); done() } catch (x) { setErr(errorText(x)) } finally { setBusy(false) } }}>
            <label className="ui-field"><span className="ui-field__label">אימייל</span><input className="ui-input ui-input--ltr" name="email" type="email" required autoComplete="email" /></label>
            <label className="ui-field"><span className="ui-field__label">סיסמה</span><input className="ui-input ui-input--ltr" name="pw" type="password" required autoComplete="current-password" /></label>
            {err && <Banner tone="danger">{err}</Banner>}
            <Btn type="submit" size="lg" block busy={busy}>התחברות <ArrowLeft /></Btn>
            {api.auth.requestReset && <a className="mx__forgot" href="#/reset">שכחתי סיסמה</a>}
          </form>
          <p className="mx__fine">עוד אין לכם חשבון? <a href="#/start">פותחים קמפיין בחינם</a></p>
        </div>
      </main>
    </div>
  )
}

const help = [
  { t: 'איך פותחים קמפיין?', d: 'לוחצים "פתחו קמפיין", עונים על חמש שאלות קצרות ומקבלים קישור. כל ההגדרות המתקדמות מחכות בדשבורד.' },
  { t: 'איך משתתפים מצטרפים?', d: 'נכנסים לקישור, בוחרים שם וקבוצה. אין צורך בהרשמה או בסיסמה. כל משתתף מקבל קוד שחזור.' },
  { t: 'מתי נספרות הנקודות?', d: 'רק אחרי שהדיווח מאושר, אוטומטית או על ידי המארגנים. עד אז הוא מסומן "ממתין לאישור".' },
  { t: 'מה קורה כשנגמרת הזכאות?', d: 'הקמפיין עובר לתצוגת תוצאות, והקישור והנתונים נשמרים. התוצאות נשארות זמניות עד שהמארגנים מאשרים אותן בדשבורד.' },
  { t: 'איך מצרפים עוד מנהלים או מדריכים?', d: 'בדשבורד: עיצוב והגדרות ← צוות. מזינים מייל ובוחרים תפקיד: מנהל שותף, מדריך של קבוצה אחת או צפייה בלבד. נוצר קישור אישי שעובד פעם אחת ורק עם המייל הזה.' },
  { t: 'איך מציגים את התחרות על מקרן או טלוויזיה?', d: 'בדשבורד לוחצים "מסך גדול לאירוע". נפתח מסך עם מרוץ הקבוצות, היעד, השעון ו-QR להצטרפות, והוא מתעדכן לבד.' },
  { t: 'אפשר לקבל QR לקבוצה מסוימת?', d: 'כן. בחלון השיתוף בוחרים קבוצה, ומקבלים קישור ו-QR שמצרפים ישר אליה. ה-QR נוצר במכשיר שלכם ואפשר להוריד אותו כתמונה.' },
  { t: 'איך מכניסים רשימת קבוצות מאקסל?', d: 'משתתפים וקבוצות ← קבוצות ← "ייבוא רשימה". מעתיקים את העמודה מאקסל ומדביקים, או בוחרים קובץ CSV. רואים מה ייכנס לפני השמירה.' },
  { t: 'אפשר לשכפל קמפיין?', d: 'כן, מרשימת הקמפיינים. מועתקים המשימות, הקבוצות, היעד והעיצוב. משתתפים, דיווחים, צוות ותאריכים לא מועתקים, והעותק נפתח כטיוטה.' },
  { t: 'יש תעודת השתתפות?', d: 'כן. אחרי שיש נקודות מאושרות, המשתתף לוחץ "התעודה שלי" ומוריד תעודה כתמונה. זו תעודת השתתפות, לא תעודת זכייה.' },
  { t: 'אפשר להוציא את רשימת המשתתפים לאקסל?', d: 'כן. משתתפים וקבוצות ← "ייצוא לאקסל". הקובץ נפתח בעברית תקינה באקסל ובגוגל שיטס.' },
  { t: 'איך עובדת ההגרלה?', d: 'בתוספות מפעילים "הגרלות". כל דיווח מאושר הוא כרטיס. בסוף היום מגרילים כרטיס אחד, רואים טבלה של כל הכרטיסים וכמה יש לכל אחד, ואפשר להקליט את ההגרלה לשליחה בקבוצה.' },
]
const ALL = CATS.flatMap((c) => c.guides)
export function HelpPage({ guide }: { guide?: string } = {}) {
  const [q, setQ] = useState('')
  // part 6: the open guide lives in the address (#/help/<id>), so a manager can send one guide as a link, and Back closes it
  const open = ALL.find((g) => g.id === guide) ?? null
  const go = (g: Guide | null) => { location.hash = g ? `#/help/${g.id}` : '#/help' }
  const needle = q.trim()
  const hit = (g: Guide, c: Cat) => !needle || (c.t + g.t + g.steps.join(' ')).includes(needle)
  const faq = help.filter((h) => !needle || (h.t + h.d).includes(needle))
  return (
    <LaunchShell title={open ? `${open.t} · GiveMitz` : 'מרכז הדרכה · GiveMitz'}>
      <section className="mx__top"><div className="container">
        <h1>מרכז הדרכה</h1><p>כל מה שאפשר לעשות במערכת, צעד אחר צעד.</p>
          <input className="mx__search" type="search" value={q} onChange={(e) => { setQ(e.target.value); if (open) go(null) }} placeholder="חיפוש במרכז ההדרכה…" aria-label="חיפוש במרכז ההדרכה" />
      </div></section>
      <div className="mx mx--in"><div className="container mx__help">
        {open ? (
          <article className="ui-card mx__art">
            <button type="button" className="ui-btn ui-btn--ghost" onClick={() => go(null)}><ArrowLeft aria-hidden="true" /> חזרה למרכז</button>
            <h2>{open.t}</h2>
            <ol>{open.steps.map((st, i) => <li key={i}>{st}</li>)}</ol>
            {open.tip && <p className="mx__tip">💡 {open.tip}</p>}
            {open.shots?.length ? (
              <div className="mx__shots">
                {open.shots.map((s) => { const img = GUIDE_SHOTS[s.id]; return img ? (
                  <figure key={s.id} className={img.phone ? 'mx__shot mx__shot--phone' : 'mx__shot'}>
                    <img src={img.src} width={img.w} height={img.h} alt={s.alt} loading="lazy" decoding="async" />
                    <figcaption>{s.alt}</figcaption>
                  </figure>
                ) : null })}
                <p className="mx__shotnote">צילומי מסך מהמערכת, מקמפיין לדוגמה. השמות בהם לא אמיתיים.</p>
              </div>
            ) : null}
          </article>
        ) : (
          <div className="mx__cats">
            {CATS.map((c) => { const gs = c.guides.filter((g) => hit(g, c)); if (!gs.length) return null
              return (<section key={c.id} className="ui-card mx__cat" aria-labelledby={`h-${c.id}`}><h2 id={`h-${c.id}`}><span aria-hidden="true">{c.icon}</span> {c.t}</h2><p>{c.d}</p>
                <ul>{gs.map((g) => <li key={g.id}><a href={`#/help/${g.id}`}>{g.t}</a></li>)}</ul></section>) })}
          </div>
        )}
        {!open && faq.length > 0 && <><h2 className="mx__h2">שאלות נפוצות</h2><div className="mx__qs">{faq.map((h) => <details key={h.t} className="ui-card"><summary>{h.t}</summary><p>{h.d}</p></details>)}</div></>}
        <div className="ui-grid-3">
          <a className="ui-card mx__ch" href="#/start"><BookOpen /><b>מדריך התחלה</b><span>חמש דקות מאפס לקמפיין</span></a>
          <a className="ui-card mx__ch" href={brand.waHref} target="_blank" rel="noopener noreferrer"><MessageCircle /><b>WhatsApp</b><span>מענה בשעות הפעילות</span></a>
          <a className="ui-card mx__ch" href={business.phoneHref}><Phone /><b>טלפון</b><span dir="ltr">{business.phone}</span></a>
        </div>
      </div></div>
    </LaunchShell>
  )
}
