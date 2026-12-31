/**
 * Campaign team: co-managers, group guides and viewers. The server (S42) enforces roles and scopes;
 * this screen only invites, lists and revokes. The invite token is shown once and the server keeps only its hash.
 */
import { useEffect, useState } from 'react'
import { Copy, MailPlus, RefreshCw, Share2, Trash2, UserX, UsersRound } from 'lucide-react'
import { api, type InviteRow, type StaffRole, type StaffRow } from '../../../api'
import { errorText } from '../../../lib/errors'
import { ROLE_LABEL, pendingInviteFor } from '../../../domain/team'
import { Banner, Btn, Empty, Modal, Seg, Skel, copyText, useToast, waHref } from '../../../components/ui/kit'
import { useDash } from '../ctx'

const inviteUrl = (token: string) => `${location.origin}${location.pathname}#/team/${token}`

export function TeamPanel() {
  const { c } = useDash()
  const toast = useToast()
  const [data, setData] = useState<{ staff: StaffRow[]; invites: InviteRow[] } | null>(null)
  const [err, setErr] = useState('')
  const [tick, setTick] = useState(0)
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<StaffRole>('manager')
  const [gid, setGid] = useState<string>('')
  const [busy, setBusy] = useState(false)
  const [made, setMade] = useState<{ email: string; url: string; text: string } | null>(null)
  const [revoke, setRevoke] = useState<StaffRow | null>(null)

  useEffect(() => {
    let live = true
    setErr('')
    api.team.list(c.id).then((d) => live && setData(d), (x) => live && setErr(errorText(x)))
    return () => { live = false }
  }, [c.id, tick])

  const okEmail = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())
  const send = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!okEmail || (role === 'guide' && !gid)) return
    setBusy(true)
    try {
      const r = await api.team.invite(c.id, { email, role, groupId: role === 'guide' ? gid : undefined })
      setMade({ email: email.trim().toLowerCase(), url: inviteUrl(r.token), text: role === 'guide' && group(gid) ? `הוזמנת להיות מדריך/ה של ${group(gid)} בקמפיין "${c.name}"` : `הוזמנת לצוות של הקמפיין "${c.name}"` })
      setEmail(''); setGid(''); setTick((t) => t + 1)
    } catch (x) { toast(errorText(x), 'err') } finally { setBusy(false) }
  }
  const group = (id?: string) => c.groups.find((g) => g.id === id)?.name
  const clash = pendingInviteFor(email, data?.invites ?? [])
  const already = pendingInviteFor(email, (data?.staff ?? []).filter((s) => s.active).map((s) => ({ ...s, email: s.email ?? '' })))

  return (
    <div className="ui-stack tm">
      <section className="ui-card ui-stack">
        <div><h2 className="ui-card__title">הזמנה לצוות</h2><p className="ui-card__sub">מי שתזמינו יקבל קישור אישי. הוא נכנס עם אותה כתובת מייל, ומקבל רק את ההרשאות שבחרתם.</p></div>
        <form className="ui-stack" onSubmit={send}>
          <label className="ui-field"><span className="ui-field__label">כתובת מייל</span><input className="ui-input ui-input--ltr" type="email" dir="ltr" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" required /></label>
          {already && <Banner tone="warn">הכתובת הזו כבר בצוות: {ROLE_LABEL[already.role].t}{group(already.groupId) ? ` · ${group(already.groupId)}` : ''}. ההזמנה החדשה תחליף את התפקיד הזה. למדריך של כמה קבוצות אפשר לבחור "מנהל/ת שותף/ה".</Banner>}
          {!already && clash && <Banner tone="warn">לכתובת הזו כבר מחכה הזמנה: {ROLE_LABEL[clash.role].t}{group(clash.groupId) ? ` · ${group(clash.groupId)}` : ''}. כל אחד מקבל בצוות תפקיד אחד וקבוצה אחת, ולכן אם יצטרף גם בהזמנה החדשה, היא תחליף את הקודמת. למדריך של כמה קבוצות אפשר לבחור "מנהל/ת שותף/ה".</Banner>}
          <div className="ui-field"><span className="ui-field__label">תפקיד</span>
            <Seg label="תפקיד" value={role} onChange={(v) => setRole(v as StaffRole)} items={(Object.keys(ROLE_LABEL) as StaffRole[]).map((r) => ({ id: r, label: ROLE_LABEL[r].t }))} />
            <span className="ui-field__hint">{ROLE_LABEL[role].d}</span>
          </div>
          {role === 'guide' && (c.groups.length
            ? <label className="ui-field"><span className="ui-field__label">הקבוצה של המדריך</span><select className="ui-input ui-select" value={gid} onChange={(e) => setGid(e.target.value)} required><option value="">בחרו קבוצה</option>{c.groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select></label>
            : <Banner tone="warn">כדי להזמין מדריך צריך קודם קבוצות בקמפיין.</Banner>)}
          <Btn type="submit" variant="dark" busy={busy} disabled={!okEmail || (role === 'guide' && !gid)}><MailPlus /> יצירת קישור הזמנה</Btn>
        </form>
      </section>

      <section className="ui-card ui-stack" aria-busy={!data && !err}>
        <h2 className="ui-card__title">הצוות</h2>
        {err ? <Banner tone="danger" action={<Btn size="sm" variant="ghost" onClick={() => setTick((t) => t + 1)}><RefreshCw /> לנסות שוב</Btn>}>{err}</Banner>
          : !data ? <><Skel h={44} /><Skel h={44} /></>
          : data.staff.length === 0 && data.invites.length === 0 ? <Empty icon={<UsersRound />} title="עוד אין צוות">אתם מנהלים את הקמפיין לבד. אפשר להזמין שותפים ומדריכים כאן למעלה.</Empty>
          : (
            <ul className="tm__list">
              {data.staff.filter((s) => s.active).map((s) => (
                <li key={s.userId}><div><b>{ROLE_LABEL[s.role].t}</b>{group(s.groupId) && <small> · {group(s.groupId)}</small>}<small className="tm__id" dir="ltr">{s.email ?? s.userId.slice(0, 8)}</small></div>
                  <Btn size="sm" variant="ghost" onClick={() => setRevoke(s)} aria-label={`הסרת ${ROLE_LABEL[s.role].t} מהצוות`}><UserX /> הסרה</Btn></li>
              ))}
              {data.invites.map((i) => (
                <li key={i.id} className="is-pending"><div><b dir="ltr">{i.email}</b><small> · {ROLE_LABEL[i.role].t}{group(i.groupId) ? ` · ${group(i.groupId)}` : ''} · ממתין עד {new Date(i.expiresAt).toLocaleDateString('he-IL')}</small></div>
                  <Btn size="sm" variant="ghost" aria-label={`ביטול ההזמנה של ${i.email}`} onClick={async () => { try { await api.team.cancelInvite(c.id, i.id); setTick((t) => t + 1); toast('ההזמנה בוטלה', 'info') } catch (x) { toast(errorText(x), 'err') } }}><Trash2 /> ביטול</Btn></li>
              ))}
            </ul>
          )}
      </section>

      <Modal open={!!made} onClose={() => setMade(null)} title="קישור ההזמנה מוכן" sub={<>שלחו אותו רק אל <b dir="ltr">{made?.email}</b>. הוא עובד פעם אחת ורק עם המייל הזה.</>}>
        <div className="ui-stack">
          <div className="tm__share"><code dir="ltr" className="tm__url">{made?.url}</code><Btn size="sm" variant="dark" onClick={async () => toast((await copyText(made!.url)) ? 'הקישור הועתק' : 'לא הצלחנו להעתיק', 'ok')}><Copy /> העתקה</Btn></div>
          {made && <Btn variant="wa" block href={waHref(`${made.text} 🙌\nנכנסים עם המייל ${made.email}:\n${made.url}`)}><Share2 /> שליחה ב-WhatsApp</Btn>}
          <p className="ui-field__hint">מטעמי אבטחה הקישור מוצג רק עכשיו. אם הוא אבד, בטלו את ההזמנה וצרו חדשה.</p>
        </div>
      </Modal>
      <Modal open={!!revoke} onClose={() => setRevoke(null)} title="להסיר מהצוות?" sub="ההרשאות נסגרות מיד. הנתונים והאישורים שכבר נתן נשמרים."
        foot={<><Btn variant="ghost" onClick={() => setRevoke(null)}>ביטול</Btn><Btn variant="dark" onClick={async () => { try { await api.team.revoke(c.id, revoke!.userId); toast('הוסר מהצוות', 'info'); setTick((t) => t + 1) } catch (x) { toast(errorText(x), 'err') } finally { setRevoke(null) } }}>הסרה</Btn></>} />
    </div>
  )
}
