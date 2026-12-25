/** #/account: the organiser's own account, and how to delete it. */
import { count } from '../../lib/count'
import { useEffect, useState } from 'react'
import { KeyRound, Trash2 } from 'lucide-react'
import { api, RejectedError } from '../../api'
import { accountApi, type AccountDeletion } from '../../api/account'
import { AppBar } from '../../components/app/common'
import { BackLink, Banner, Btn, Field, Modal, Skel, StateScreen, useToast } from '../../components/ui/kit'
import { brand } from '../../config/brand'
import { errorText } from '../../lib/errors'
import { useAsync } from '../../lib/useAsync'
import './account.css'

const WA = brand.waHref + '?text=' + encodeURIComponent('שלום, אני רוצה למחוק את החשבון שלי ב-GiveMitz')
const day = (iso: string) => new Date(iso).toLocaleDateString('he-IL', { weekday: 'long', day: 'numeric', month: 'long' })
const WHY: Record<string, string> = {
  RUNNING_CAMPAIGN: 'יש קמפיין פעיל עם משתתפים. סיימו אותו, ואז אפשר למחוק את החשבון.',
  OPERATOR: 'חשבון של מפעיל המערכת לא נמחק מכאן.',
  EMAIL_MISMATCH: 'האימייל לא תואם לאימייל של החשבון.',
}
const say = (e: unknown) => (e instanceof RejectedError && WHY[e.code]) || errorText(e)

export function AccountPage() {
  const acc = useAsync(() => api.auth.current(), [])
  useEffect(() => { document.title = 'החשבון שלי · GiveMitz' }, [])
  if (acc.loading) return <div className="acc" aria-busy="true" />
  if (!acc.data) return <StateScreen icon={<KeyRound />} color="sky" title="צריך להתחבר" actions={<Btn variant="dark" href="#/login">התחברות</Btn>}>התחברו כדי לראות את החשבון שלכם.</StateScreen>
  return (
    <div className="acc">
      <AppBar><BackLink href="#/campaigns">לקמפיינים שלי</BackLink></AppBar>
      <main className="container acc__in">
        <h1>החשבון שלי</h1>
        <dl className="ui-card acc__who"><div><dt>שם</dt><dd>{acc.data.name}</dd></div><div><dt>אימייל</dt><dd dir="ltr">{acc.data.email}</dd></div></dl>
        <Deletion email={acc.data.email} />
      </main>
    </div>
  )
}

function Deletion({ email }: { email: string }) {
  const a = accountApi()
  const toast = useToast()
  const st = useAsync(() => a?.deletion() ?? Promise.resolve(null), [])
  const [now, setNow] = useState<AccountDeletion | null>(null)
  const [open, setOpen] = useState(false)
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const d = now ?? st.data
  const act = async (fn: () => Promise<AccountDeletion>, done: string) => { setBusy(true); try { setNow(await fn()); setOpen(false); setTyped(''); toast(done, 'ok') } catch (e) { toast(say(e), 'err') } finally { setBusy(false) } }
  if (!a || (st.error && !d)) return <section className="ui-card acc__del"><h2>מחיקת החשבון</h2><p>רוצים למחוק את החשבון? כתבו לנו ונטפל בזה.</p><Btn variant="ghost" href={WA}>כתבו לנו בוואטסאפ</Btn></section>
  if (!d) return <section className="ui-card acc__del" aria-busy="true"><Skel w="40%" h={22} /><Skel /></section>
  if (d.pending) return (
    <section className="ui-card acc__del">
      <h2>מחיקת החשבון</h2>
      {d.cancellable && d.dueAt ? <><Banner tone="danger">החשבון יימחק ב{day(d.dueAt)}.</Banner><p>עד אז הכול נשאר כמו שהוא, ואפשר להתחרט.</p><Btn variant="dark" busy={busy} onClick={() => void act(() => a.cancelDeletion(), 'המחיקה בוטלה. החשבון נשאר.')}>להשאיר את החשבון</Btn></>
        : <p role="status">החשבון נמחק ממש עכשיו. זה יכול לקחת כמה שעות.</p>}
    </section>
  )
  return (
    <section className="ui-card acc__del">
      <h2>מחיקת החשבון</h2>
      <p>כל הקמפיינים, המשתתפים, התמונות והטקסטים שלכם יימחקו. יש 14 ימים להתחרט.</p>
      {d.blocker ? <Banner tone="info">{WHY[d.blocker]}</Banner> : <Btn variant="ghost" onClick={() => setOpen(true)}><Trash2 /> מחיקת החשבון</Btn>}
      <Modal open={open} onClose={() => setOpen(false)} title="למחוק את החשבון?" foot={<><Btn variant="danger" busy={busy} disabled={typed.trim().toLowerCase() !== email.toLowerCase()} onClick={() => void act(() => a.requestDeletion(typed.trim()), 'הבקשה נקלטה. יש 14 ימים להתחרט.')}>מחיקה בעוד 14 ימים</Btn><Btn variant="ghost" onClick={() => setOpen(false)}>ביטול</Btn></>}>
        <ul className="acc__list">
          <li>יימחקו: <b>{count(d.campaigns, 'קמפיין אחד', 'קמפיינים')}</b>, <b>{count(d.participants, 'משתתף אחד', 'משתתפים')}</b>, והחידונים, התמונות והעיצובים.</li>
          <li>הדפים הציבוריים יירדו מהאתר.</li>
          <li>רשומות של תשלומים נשמרות לפי חוק, בלי פרטי המשתתפים.</li>
        </ul>
        <Field label="לאישור, כתבו את האימייל של החשבון">{(id) => <input id={id} className="ui-input" dir="ltr" type="email" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} />}</Field>
      </Modal>
    </section>
  )
}
