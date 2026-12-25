/**
 * "הארגון": all the owner's campaigns side by side (branches), a fair competition between them, shared goals across
 * campaigns, a consolidated export, and the two-step ownership transfer of THIS campaign. Owner only: team members
 * (guides included) never see other campaigns here; the server returns nothing for them.
 */
import { count } from '../../lib/count'
import { useEffect, useState } from 'react'
import { ArrowLeftRight, Building2, Copy, Download, Flag, Plus, RefreshCw, Trash2, Trophy } from 'lucide-react'
import { RejectedError } from '../../api/contracts'
import { opsAccount, opsFor, type OrgGoal, type OrgOverview, type PastReceipt, type TransferBlock, type TransferState } from '../../api/ops'
import { Banner, Btn, Empty, IconBtn, Modal, Skel, copyText, num, useToast } from '../../components/ui/kit'
import { downloadCsv } from '../../lib/csv'
import { errorText } from '../../lib/errors'
import { link } from '../../lib/router'
import { useDash } from '../../pages/dashboard/ctx'
import { Meter } from './charts'
import { csvOrg } from './exports'

const STATUS: Record<string, string> = { DRAFT: 'טיוטה', FREE_ACTIVE: 'פעיל', LIVE: 'פעיל', ENDED: 'הסתיים', CANCELLED: 'בוטל', PAID_READY: 'מוכן', TRIAL: 'ניסיון', TRIAL_ENDED: 'הסתיים', draft: 'טיוטה', ready: 'מוכן', active: 'פעיל', results: 'הסתיים', cancelled: 'בוטל' }
const rate = (a?: number, b?: number) => (a && b ? Math.round((100 * a) / b) : 0)

export function OrgView() {
  const { c } = useDash()
  const org = (c.demo ? opsFor(c) : opsAccount())?.org
  const [st, setSt] = useState<{ data?: OrgOverview; error?: unknown; loading: boolean }>({ loading: true })
  const [goal, setGoal] = useState<Partial<OrgGoal> | null>(null)
  const toast = useToast()
  const load = () => { if (!org) return; setSt((s) => ({ ...s, loading: true })); org.overview().then((data) => setSt({ data, loading: false }), (error) => setSt({ error, loading: false })) }
  useEffect(load, [c.id])
  if (!org) return <Empty icon={<Building2 />} title="תצוגת הארגון עוד לא זמינה">כשהעדכון יופעל, תראו כאן את כל הקמפיינים שלכם יחד, תחרות בין סניפים ויעד משותף.</Empty>
  if (st.loading && !st.data) return <div className="ui-stack" aria-busy="true" aria-label="טוען"><Skel h={120} /><Skel h={200} /></div>
  if (st.error || !st.data) return <Empty alert icon={<RefreshCw />} title="לא הצלחנו לטעון" action={<Btn variant="dark" onClick={load}>לנסות שוב</Btn>}>{errorText(st.error)}</Empty>
  const o = st.data
  const running = o.campaigns.filter((x) => x.totals && x.totals.participants > 0)
  const ranked = [...running].sort((x, y) => (y.totals!.points / Math.max(1, y.totals!.participants)) - (x.totals!.points / Math.max(1, x.totals!.participants)))
  const sum = (k: 'participants' | 'reports' | 'approved' | 'points') => o.campaigns.reduce((s, x) => s + (x.totals?.[k] ?? 0), 0)
  return (
    <div className="ui-stack op">
      {o.demo && <Banner tone="demo">הדגמה: כאן רואים את כל הקמפיינים של הארגון במקום אחד.</Banner>}
      <section className="ui-card">
        <div className="ui-card__head">
          <div><h2 className="ui-card__title"><Building2 size={18} /> {o.name ?? 'הארגון שלי'}</h2><p className="ui-card__sub">{count(o.campaigns.length, 'קמפיין אחד', 'קמפיינים')} · רק אתם רואים את התצוגה הזו</p></div>
          <Btn size="sm" variant="ghost" onClick={() => downloadCsv('כל הקמפיינים', csvOrg(o))}><Download /> דוח מאוחד</Btn>
        </div>
        <div className="op__mini"><span><b>{count(sum('participants'), 'משתתף אחד', 'משתתפים')}</b></span><span><b>{count(sum('reports'), 'דיווח אחד', 'דיווחים')}</b></span><span><b className="num">{num(sum('approved'))}</b> אושרו</span><span><b>{count(sum('points'), 'נקודה אחת', 'נקודות')}</b></span></div>
        <div className="op__scroll"><table className="ui-table op__table op__cards">
          <thead><tr><th scope="col">קמפיין</th><th scope="col">מצב</th><th scope="col">משתתפים</th><th scope="col">השתתפות</th><th scope="col">דיווחים</th><th scope="col">נקודות</th><th scope="col">יעד</th></tr></thead>
          <tbody>{o.campaigns.map((x) => (
            <tr key={x.id}><td>{x.id === c.id ? <b>{x.name}</b> : <a href={link.dashboard(x.id, 'insights')}>{x.name}</a>}</td><td>{STATUS[x.status] ?? x.status}</td>
              <td className="num" data-l="משתתפים">{x.totals ? num(x.totals.participants) : '–'}</td><td className="num" data-l="השתתפות">{x.totals ? `${rate(x.totals.activeParticipants, x.totals.participants)}%` : '–'}</td>
              <td className="num" data-l="דיווחים">{x.totals ? num(x.totals.reports) : '–'}</td><td className="num" data-l="נקודות">{x.totals ? num(x.totals.points) : '–'}</td>
              <td className="num" data-l="יעד">{x.goal.amount && x.goal.progress !== null ? `${rate(x.goal.progress, x.goal.amount)}%` : '–'}</td></tr>
          ))}</tbody>
        </table></div>
      </section>

      {ranked.length >= 2 && (
        <section className="ui-card">
          <div className="ui-card__head"><h2 className="ui-card__title"><Trophy size={18} /> תחרות בין סניפים</h2><small className="ui-muted">נקודות למשתתף, כדי שסניף קטן יוכל לנצח סניף גדול</small></div>
          <ol className="op__league">{ranked.map((x, i) => (
            <li key={x.id}><span className="num op__place">{i + 1}</span><b>{x.name}</b><span className="num">{(x.totals!.points / Math.max(1, x.totals!.participants)).toFixed(1)}</span><small className="ui-muted">נק׳ למשתתף · {rate(x.totals!.activeParticipants, x.totals!.participants)}% השתתפות</small></li>
          ))}</ol>
        </section>
      )}

      <section className="ui-card">
        <div className="ui-card__head"><h2 className="ui-card__title"><Flag size={18} /> יעדים משותפים</h2>{o.goals.length < 10 && o.campaigns.length >= 2 && <Btn size="sm" variant="soft" onClick={() => setGoal({ name: '', unit: '', amount: 1000, parts: [] })}><Plus /> יעד חדש</Btn>}</div>
        {!o.goals.length ? <p className="ui-muted">יעד אחד לכמה קמפיינים, למשל "10,000 פרקי תהילים לכל הסניפים". ההתקדמות נספרת מהדיווחים המאושרים בכל קמפיין.</p> : (
          <ul className="op__goals">{o.goals.map((g) => {
            const total = g.parts.reduce((s, p) => s + p.amount, 0)
            return (
              <li key={g.id}>
                <div className="ui-row"><b>{g.name}</b><span className="num">{num(total)} / {num(g.amount)} {g.unit}</span>
                  <span className="op__acts"><Btn size="sm" variant="ghost" onClick={() => setGoal(g)}>עריכה</Btn>
                    <IconBtn label={`מחיקת ${g.name}`} onClick={async () => { if (!confirm(`למחוק את היעד "${g.name}"?`)) return; try { await org.removeGoal(g.id, g.version); load() } catch (x) { toast(errorText(x), 'err') } }}><Trash2 /></IconBtn></span></div>
                <Meter label={g.name} value={total} max={g.amount} tone="sky" />
                <small className="ui-muted">{g.parts.map((p) => `${p.name}: ${num(p.amount)}`).join(' · ')}</small>
              </li>
            )
          })}</ul>
        )}
      </section>

      {!c.demo || c.id !== 'demo' ? <TransferCard /> : null}
      {!c.demo ? <PastReceiptsCard /> : null}
      {goal && <GoalModal o={o} g={goal} onClose={() => setGoal(null)} onSaved={() => { setGoal(null); load() }} />}
    </div>
  )
}

function GoalModal({ o, g, onClose, onSaved }: { o: OrgOverview; g: Partial<OrgGoal>; onClose: () => void; onSaved: () => void }) {
  const { c } = useDash()
  const org = (c.demo ? opsFor(c) : opsAccount())?.org
  const toast = useToast()
  const [name, setName] = useState(g.name ?? ''), [unit, setUnit] = useState(g.unit ?? ''), [amount, setAmount] = useState(g.amount ?? 1000)
  const [ids, setIds] = useState<string[]>(g.parts?.map((p) => p.campaignId) ?? [])
  const [busy, setBusy] = useState(false)
  const units = [...new Set(o.campaigns.map((x) => x.goal.unit).filter(Boolean))] as string[]
  const err = !name.trim() ? 'תנו שם ליעד.' : !unit.trim() ? 'במה סופרים (למשל: פרקים)?' : !(amount > 0) ? 'כמה צריך להגיע?' : ids.length < 1 ? 'בחרו קמפיינים.' : null
  const save = async () => { if (err || !org) return; setBusy(true); try { await org.saveGoal({ id: g.id, version: g.version, name, unit, amount, campaignIds: ids }); onSaved() } catch (x) { toast(errorText(x), 'err') } finally { setBusy(false) } }
  return (
    <Modal open onClose={onClose} title={g.id ? 'עריכת יעד משותף' : 'יעד משותף חדש'} foot={<><Btn variant="ghost" onClick={onClose}>ביטול</Btn><Btn variant="dark" busy={busy} disabled={!!err} onClick={save}>שמירה</Btn></>}>
      <div className="ui-stack">
        <label className="ui-field"><span className="ui-field__label">שם</span><input className="ui-input" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label className="ui-field"><span className="ui-field__label">יחידה (כמו ביעד של הקמפיינים)</span><input className="ui-input" maxLength={60} list="op-units" value={unit} onChange={(e) => setUnit(e.target.value)} /><datalist id="op-units">{units.map((u) => <option key={u} value={u} />)}</datalist></label>
        <label className="ui-field"><span className="ui-field__label">כמה ביחד</span><input className="ui-input num" type="number" min={1} value={amount} onChange={(e) => setAmount(Number(e.target.value))} /></label>
        <fieldset className="op__step"><legend>אילו קמפיינים</legend>{o.campaigns.map((x) => <label key={x.id} className="op__check"><input type="checkbox" checked={ids.includes(x.id)} onChange={(e) => setIds(e.target.checked ? [...ids, x.id] : ids.filter((i) => i !== x.id))} /> {x.name}</label>)}</fieldset>
        {err && <p className="ui-field__hint">{err}</p>}
      </div>
    </Modal>
  )
}

const BLOCK: Record<TransferBlock, string> = {
  PAYMENT_PENDING: 'יש תשלום פתוח שעוד לא הושלם. סיימו או בטלו אותו לפני ההעברה.',
  PAID_NOT_ACTIVATED: 'יש רכישה ששולמה ועוד לא הופעלה. הפעילו אותה (או בקשו החזר) לפני ההעברה.',
  PAYMENT_EXCEPTION_OPEN: 'יש בירור תשלום פתוח מול הצוות שלנו. אחרי שייסגר אפשר להעביר.',
}
const ROLE: Record<string, string> = { manager: 'מנהל/ת', guide: 'מדריך/ה', viewer: 'צפייה' }

/** Receipts the previous owner paid for campaigns they handed over: read only, stay theirs after the transfer. */
function PastReceiptsCard() {
  const org = opsAccount()?.org
  const [rows, setRows] = useState<PastReceipt[] | null>(null)
  useEffect(() => { org?.pastReceipts().then(setRows, () => setRows(null)) }, [org])
  if (!org || !rows || rows.length === 0) return null
  return (
    <section className="ui-card" aria-labelledby="past-receipts-h">
      <div className="ui-card__head"><h2 className="ui-card__title" id="past-receipts-h">קבלות של קמפיינים שהעברתם</h2></div>
      <p className="ui-muted">הרכישות נשארות עם הקמפיין אצל הבעלים החדשים. כאן אתם ממשיכים לראות את הקבלות ששילמתם.</p>
      <ul className="ui-stack" role="list">
        {rows.map((r) => (
          <li key={r.orderId} className="op__row">
            <b>{r.campaignName}</b> · <span className="num">₪{num(Math.round(r.amountAgorot / 100))}</span>
            {r.paidAt ? <> · שולם {new Date(r.paidAt).toLocaleDateString('he-IL', { timeZone: 'Asia/Jerusalem' })}</> : null}
            {r.state === 'REFUNDED' ? ' · הוחזר' : null}
            {r.reference ? <> · אסמכתא <code dir="ltr">{r.reference}</code></> : null}
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Two steps: the owner creates a one-time link for one e-mail; the recipient signs in with that verified e-mail and accepts. */
function TransferCard() {
  const { c } = useDash()
  const org = (c.demo ? opsFor(c) : opsAccount())?.org
  const toast = useToast()
  const [st, setSt] = useState<TransferState | null>(null)
  const [open, setOpen] = useState(false)
  const [email, setEmail] = useState(''), [confirmName, setConfirmName] = useState('')
  const [token, setToken] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // the server keeps a campaign that runs free with the account that opened it (one free campaign per account)
  const free = !c.demo && c.entitlement.plan === 'free' && !!c.entitlement.activatedAt
  const load = () => { org?.transferStatus(c.id).then(setSt, () => setSt(null)) }
  useEffect(load, [c.id])
  if (!org) return null
  const url = token ? `${link.shareUrl(c.slug).split('#')[0]}#/transfer/${token}` : ''
  const start = async () => {
    setBusy(true)
    try { const r = await org.startTransfer(c.id, email, confirmName); setToken(r.token); load() } catch (x) { toast(x instanceof RejectedError && x.code === 'CONFLICT' ? 'אי אפשר להעביר את הקמפיין הזה: קמפיין שהתחיל בחינם נשאר בחשבון שפתח אותו.' : errorText(x), 'err') } finally { setBusy(false) }
  }
  const okEmail = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())
  const decide = async (userId: string, d: 'confirm' | 'drop') => {
    setBusy(true)
    try { await org.decideStaff(c.id, userId, d); toast(d === 'confirm' ? 'חבר הצוות אושר ויכול לעבוד שוב' : 'חבר הצוות הוסר'); load() } catch (x) { toast(errorText(x), 'err') } finally { setBusy(false) }
  }
  return (
    <section className="ui-card">
      <div className="ui-card__head"><h2 className="ui-card__title"><ArrowLeftRight size={18} /> העברת בעלות על הקמפיין</h2></div>
      {st?.pausedStaff && st.pausedStaff.length > 0 && (
        <div className="ui-stack" role="region" aria-label="צוות שממתין לאישור שלכם">
          <Banner tone="warn">הקמפיין עבר אליכם. אנשי הצוות הקודמים מושהים עד שתאשרו כל אחד מהם (או תסירו).</Banner>
          <ul className="ui-stack" role="list">
            {st.pausedStaff.map((p) => (
              <li key={p.userId} className="op__row">
                <span>{p.email ? <b dir="ltr">{p.email}</b> : 'חבר/ת צוות'} · {ROLE[p.role] ?? p.role}</span>
                <span className="op__acts">
                  <Btn size="sm" variant="dark" busy={busy} onClick={() => decide(p.userId, 'confirm')}>אישור</Btn>
                  <Btn size="sm" variant="ghost" busy={busy} onClick={() => decide(p.userId, 'drop')}>הסרה</Btn>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {st?.pending ? (
        <div className="ui-stack">
          <p>ממתין לאישור של <b dir="ltr">{st.pending.email}</b> עד {new Date(st.pending.expiresAt).toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem' })}.</p>
          <span className="op__acts"><Btn size="sm" variant="ghost" busy={busy} onClick={async () => { setBusy(true); try { await org.cancelTransfer(c.id); setToken(null); load(); toast('ההעברה בוטלה') } catch (x) { toast(errorText(x), 'err') } finally { setBusy(false) } }}>ביטול ההעברה</Btn></span>
        </div>
      ) : <>
        <p className="ui-muted">שני שלבים: אתם יוצרים קישור חד־פעמי לכתובת מייל אחת, והנמען מאשר אחרי שהוא מתחבר עם המייל הזה. אחרי האישור הקמפיין עובר לחשבון שלו, ואתם כבר לא רואים אותו (אפשר לבקש שיצרף אתכם לצוות). היסטוריית הרכישות נשארת עם הקמפיין, ואתם ממשיכים לראות את הקבלות ששילמתם. אנשי הצוות מושהים עד שהבעלים החדשים יאשרו אותם. קמפיין חינמי או קמפיין עם תשלום פתוח לא עוברים.</p>
        {free ? <Banner tone="info">קמפיין שפועל בחינם נשאר בחשבון שפתח אותו. אפשר להעביר קמפיין ששולם עליו, או טיוטה לפני ההפעלה.</Banner> : st?.blocked ? <Banner tone="warn">{BLOCK[st.blocked]}</Banner> : null}
        <span className="op__acts"><Btn size="sm" variant="ghost" disabled={free || !!st?.blocked} onClick={() => setOpen(true)}>העברה לחשבון אחר</Btn></span>
      </>}
      <Modal open={open} onClose={() => { setOpen(false); setToken(null) }} title="העברת בעלות" sub="שום מייל לא נשלח מכאן. את הקישור אתם שולחים בעצמכם."
        foot={token ? <Btn variant="dark" onClick={() => { setOpen(false); setToken(null) }}>סיום</Btn> : <><Btn variant="ghost" onClick={() => setOpen(false)}>ביטול</Btn><Btn variant="danger" busy={busy} disabled={!okEmail || confirmName !== c.name} onClick={start}>יצירת קישור העברה</Btn></>}>
        {token ? (
          <div className="ui-stack">
            <Banner tone="warn">הקישור מוצג פעם אחת בלבד, ותקף 72 שעות. מי שמחזיק בו ומחובר עם <b dir="ltr">{email.trim().toLowerCase()}</b> יכול לקבל את הקמפיין.</Banner>
            <div className="dsh__link"><code dir="ltr">{url}</code><Btn size="sm" variant="dark" onClick={async () => toast((await copyText(url)) ? 'הקישור הועתק' : 'לא הצלחנו להעתיק')}><Copy /> העתקה</Btn></div>
          </div>
        ) : (
          <div className="ui-stack">
            <label className="ui-field"><span className="ui-field__label">המייל של הבעלים החדשים</span><input className="ui-input" type="email" dir="ltr" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" /></label>
            <label className="ui-field"><span className="ui-field__label">לאישור, הקלידו את שם הקמפיין: <b>{c.name}</b></span><input className="ui-input" value={confirmName} onChange={(e) => setConfirmName(e.target.value)} /></label>
          </div>
        )}
      </Modal>
    </section>
  )
}
