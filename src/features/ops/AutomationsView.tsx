/**
 * "אוטומציות": the organizer picks WHEN and WHAT. One shared server queue runs them (exactly once each);
 * this screen shows the rules, what is coming (timeline + month calendar), what already ran, and the prepared drafts.
 * Nothing is ever sent from here: WhatsApp texts, flyers and certificates are drafts to copy or print.
 */
import { useEffect, useMemo, useState } from 'react'
import { CalendarDays, Clock, Copy, Pause, Play, Plus, RefreshCw, Trash2, Wand2, X, Zap } from 'lucide-react'
import type { Campaign } from '../../domain/app'
import { opsFor, ruleInputError, OWNER_ONLY_ACTIONS, PARTICIPANT_ACTIONS, PARTICIPANT_TRIGGERS, PLACEHOLDERS, type ActionKind, type Automations, type RuleInput, type TriggerKind } from '../../api/ops'
import { Badge, Banner, Btn, DemoBadge, Empty, IconBtn, Modal, Seg, Skel, copyText, useToast } from '../../components/ui/kit'
import { api } from '../../api'
import { errorText } from '../../lib/errors'
import { link } from '../../lib/router'
import { useDash } from '../../pages/dashboard/ctx'
import { ACTION, TRIGGER, codeText, describe } from './labels'
import { invalidateAnalytics } from './useAnalytics'
import { BoxPick } from '../glue/BoxPick' // ws-glue

const when = (iso: string) => new Date(iso).toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem', weekday: 'short', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' })
const dayKey = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' })

export function AutomationsView() {
  const { c } = useDash()
  const toast = useToast()
  const ops = opsFor(c)
  const au = ops?.automations
  const [st, setSt] = useState<{ data?: Automations; error?: unknown; loading: boolean }>({ loading: true })
  const [edit, setEdit] = useState<Partial<RuleInput> | null>(null)
  const [busy, setBusy] = useState('')
  const [view, setView] = useState<'list' | 'calendar'>('list')
  const load = () => { if (!au) return; setSt((s) => ({ ...s, loading: true })); au.read(c.id).then((data) => setSt({ data, loading: false }), (error) => setSt({ error, loading: false })) }
  useEffect(load, [c.id])
  if (!au) return <Empty icon={<Wand2 />} title="מרכז האוטומציות עוד לא זמין">כשהעדכון יופעל, תוכלו לקבוע כאן מה קורה ומתי: באנר בתחילת הקמפיין, שעת כפל בערב, בונוס למצטרפים ועוד.</Empty>
  if (st.loading && !st.data) return <div className="ui-stack" aria-busy="true" aria-label="טוען אוטומציות"><Skel h={90} /><Skel h={160} /></div>
  if (st.error || !st.data) return <Empty alert icon={<RefreshCw />} title="לא הצלחנו לטעון את האוטומציות" action={<Btn variant="dark" onClick={load}>לנסות שוב</Btn>}>{errorText(st.error)}</Empty>
  const a = st.data
  const ruleName = (id: string) => a.rules.find((r) => r.id === id)?.name ?? ''
  const act = async <T,>(key: string, fn: () => Promise<T>, ok: string, said?: (x: T) => string) => { // said: what really happened, when the server tells (it may have been skipped)
    setBusy(key)
    try { const x = await fn(), t = said?.(x) || ok; toast(t, /^(דולג|נכשל)/.test(t) ? 'info' : 'ok'); load(); invalidateAnalytics(c.id) } catch (x) { toast(errorText(x), 'err') } finally { setBusy('') }
  }
  const dueNow = a.upcoming.filter((u) => Date.parse(u.dueAt) <= Date.now()).length
  const schedulerOk = a.schedulerAt && Date.now() - Date.parse(a.schedulerAt) < 10 * 6e4
  return (
    <div className="ui-stack op">
      {a.demo && <Banner tone="demo">הדגמה: האוטומציות נשמרות בדפדפן הזה ורצות כשלוחצים "הפעלה עכשיו".</Banner>}
      {!a.demo && !schedulerOk && <Banner tone="info" action={<Btn size="sm" variant="dark" busy={busy === 'run'} onClick={() => act('run', () => au.runDue(c.id), 'הופעלו האוטומציות שהגיע זמנן')}>הפעלה עכשיו</Btn>}>ההפעלה האוטומטית עוד לא פועלת. אוטומציות שהגיע זמנן ירוצו כשתלחצו "הפעלה עכשיו".</Banner>}
      <section className="ui-card op__auhead">
        <div>
          <h2 className="ui-card__title"><Wand2 size={18} /> אוטומציות</h2>
          <p className="ui-card__sub">בוחרים מתי ומה. כל אוטומציה רצה פעם אחת בכל מועד, ונרשמת ביומן. שום הודעה לא נשלחת לבד: וואטסאפ, פליירים ותעודות מוכנים כאן כטיוטה.</p>
        </div>
        <span className="op__acts">
          {(a.demo || dueNow > 0) && <Btn size="sm" variant="ghost" busy={busy === 'run'} onClick={() => act('run', () => au.runDue(c.id), 'בוצע')}><Play /> הפעלה עכשיו{dueNow > 0 ? ` (${dueNow})` : ''}</Btn>}
          <Btn size="sm" variant="dark" onClick={() => setEdit({ trigger: 'campaign_start', triggerParams: {}, action: 'show_banner', actionParams: { hours: 24 } })} disabled={a.rules.length >= 30}><Plus /> אוטומציה חדשה</Btn>
        </span>
      </section>

      {a.drafts.length > 0 && <Drafts a={a} c={c} onDismiss={(id) => act(`d${id}`, () => au.dismissDraft(c.id, id), 'הוסר')} />}

      {!a.rules.length ? (
        <Empty icon={<Wand2 />} title="עוד אין אוטומציות" action={<Btn variant="dark" onClick={() => setEdit({ trigger: 'campaign_start', triggerParams: {}, action: 'show_banner', actionParams: { text: 'הקמפיין התחיל! כל מעשה טוב נספר', hours: 24 } })}><Plus /> להתחיל מבאנר פתיחה</Btn>}>
          רעיונות: באנר כשהקמפיין מתחיל, שעת כפל בחמישי בערב, 5 נקודות בונוס לכל מצטרף, הודעת וואטסאפ מוכנה כשמגיעים לחצי מהיעד.
        </Empty>
      ) : (
        <section className="ui-card">
          <div className="ui-card__head"><h2 className="ui-card__title">הכללים שלכם</h2><span className="ui-muted"><span className="num">{a.rules.length}</span>/30</span></div>
          <ul className="op__rules">
            {a.rules.map((r) => {
              const mine = a.role === 'owner' || !OWNER_ONLY_ACTIONS.includes(r.action)
              return (
                <li key={r.id} className={r.active ? '' : 'is-off'}>
                  <div className="op__rule">
                    <b>{r.name}</b>{!r.active && <Badge>מושהה</Badge>}
                    <p>{describe(r, c.tasks, c.levels ?? [])}</p>
                    <small className="ui-muted">{r.firedCount ? `${r.firedCount === 1 ? 'רצה פעם אחת' : `רצה ${r.firedCount} פעמים`} · אחרונה ${when(r.lastFiredAt!)}` : startPassed(c, r) ? 'לא תרוץ: הקמפיין כבר התחיל' : 'עוד לא רצה'}</small>
                  </div>
                  {mine && <span className="op__acts">
                    {r.trigger === 'special_event' && r.active && <Btn size="sm" variant="soft" busy={busy === `f${r.id}`} onClick={() => act(`f${r.id}`, () => au.fire(c.id, r.id, crypto.randomUUID()), 'בוצע', (x) => codeText(x.code))}><Zap /> עכשיו</Btn>}
                    <Btn size="sm" variant="ghost" onClick={() => setEdit({ id: r.id, version: r.version, name: r.name, trigger: r.trigger, triggerParams: r.triggerParams, action: r.action, actionParams: r.actionParams })}>עריכה</Btn>
                    <IconBtn label={r.active ? `השהיית ${r.name}` : `הפעלת ${r.name}`} disabled={busy === `p${r.id}`} onClick={() => act(`p${r.id}`, () => au.save(c.id, r.active ? 'pause' : 'resume', { id: r.id, version: r.version }), r.active ? 'הושהה' : 'הופעל')}>{r.active ? <Pause /> : <Play />}</IconBtn>
                    <IconBtn label={`מחיקת ${r.name}`} disabled={busy === `x${r.id}`} onClick={() => { if (confirm(`למחוק את "${r.name}"? היומן נשמר.`)) act(`x${r.id}`, () => au.save(c.id, 'archive', { id: r.id, version: r.version }), 'נמחק') }}><Trash2 /></IconBtn>
                  </span>}
                </li>
              )
            })}
          </ul>
        </section>
      )}

      <section className="ui-card">
        <div className="ui-card__head">
          <h2 className="ui-card__title"><CalendarDays size={18} /> לוח זמנים</h2>
          <Seg label="תצוגה" value={view} onChange={setView} items={[{ id: 'list', label: 'ציר זמן' }, { id: 'calendar', label: 'חודש' }]} />
        </div>
        {view === 'list' ? <Timeline a={a} ruleName={ruleName} /> : <MonthCalendar a={a} ruleName={ruleName} />}
      </section>

      <p className="ui-muted op__note">שעון ישראל. שעת כפל מוגבלת ל-<span className="num">{a.doubleHour.max}</span> בקמפיין (נוצלו <span className="num">{a.doubleHour.used}</span>), ולא מצטברת עם האתגר היומי: דיווח שווה לכל היותר כפול.</p>
      {edit && <RuleEditor c={c} a={a} init={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load() }} />}
    </div>
  )
}

function Timeline({ a, ruleName }: { a: Automations; ruleName: (id: string) => string }) {
  const items = [
    ...a.upcoming.filter((u) => u.kind === 'fire').map((u) => ({ at: u.dueAt, k: `u${u.ruleId}${u.key}`, name: ruleName(u.ruleId), text: 'מתוזמן', tone: 'sky' as const })),
    ...a.runs.map((r) => ({ at: r.at, k: r.id, name: r.ruleName, text: codeText(r.code), tone: r.status === 'done' ? 'spark' as const : r.status === 'failed' ? 'coral' as const : 'ink' as const })),
  ].sort((x, y) => y.at.localeCompare(x.at))
  const watches = a.upcoming.filter((u) => u.kind === 'watch')
  const events = a.rules.filter((r) => r.active && PARTICIPANT_TRIGGERS.includes(r.trigger))
  if (!items.length && !watches.length && !events.length) return <p className="ui-muted">עוד אין מה להציג. אחרי שתוסיפו אוטומציה, המועדים שלה יופיעו כאן.</p>
  const now = new Date().toISOString()
  return (
    <div className="op__tl">
      {(watches.length > 0 || events.length > 0) && <p className="ui-muted">פועלות ברקע: {[...watches.map((w) => ruleName(w.ruleId)), ...events.map((r) => r.name)].join(' · ')}</p>}
      <ol>
        {items.slice(0, 40).map((x) => (
          <li key={x.k} className={x.at > now ? 'is-future' : ''}>
            <time dateTime={x.at}>{when(x.at)}</time>
            <span><b>{x.name}</b> <Badge tone={x.tone}>{x.text}</Badge></span>
          </li>
        ))}
      </ol>
    </div>
  )
}

function MonthCalendar({ a, ruleName }: { a: Automations; ruleName: (id: string) => string }) {
  const [off, setOff] = useState(0)
  const base = new Date(); base.setDate(1); base.setMonth(base.getMonth() + off)
  const y = base.getFullYear(), m = base.getMonth(), first = new Date(y, m, 1).getDay(), daysIn = new Date(y, m + 1, 0).getDate()
  const byDay = useMemo(() => {
    const map = new Map<string, { name: string; past: boolean }[]>()
    for (const u of a.upcoming.filter((x) => x.kind === 'fire')) { const k = dayKey(u.dueAt); map.set(k, [...(map.get(k) ?? []), { name: ruleName(u.ruleId), past: false }]) }
    for (const r of a.runs) { const k = dayKey(r.at); map.set(k, [...(map.get(k) ?? []), { name: r.ruleName, past: true }]) }
    return map
  }, [a])
  const key = (d: number) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
  return (
    <div>
      <div className="op__calnav">
        <IconBtn label="החודש הקודם" onClick={() => setOff(off - 1)}>›</IconBtn>
        <b>{base.toLocaleDateString('he-IL', { month: 'long', year: 'numeric' })}</b>
        <IconBtn label="החודש הבא" onClick={() => setOff(off + 1)}>‹</IconBtn>
      </div>
      <div className="op__cal" role="grid" aria-label="אוטומציות לפי יום">
        {['א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ש'].map((d) => <span key={d} className="op__calh" role="columnheader">{d}</span>)}
        {Array.from({ length: first }, (_, i) => <span key={`e${i}`} />)}
        {Array.from({ length: daysIn }, (_, i) => {
          const list = byDay.get(key(i + 1)) ?? []
          return (
            <span key={i} role="gridcell" className={`op__cald ${list.length ? 'has' : ''}`} aria-label={list.length ? `${i + 1}: ${list.map((x) => x.name).join(', ')}` : String(i + 1)} title={list.map((x) => x.name).join('\n')}>
              <span className="num">{i + 1}</span>
              {list.slice(0, 3).map((x, k) => <i key={k} className={x.past ? 'is-past' : ''} />)}
            </span>
          )
        })}
      </div>
    </div>
  )
}

function Drafts({ a, c, onDismiss }: { a: Automations; c: Campaign; onDismiss: (id: string) => void }) {
  const toast = useToast()
  const url = link.shareUrl(c.slug)
  return (
    <section className="ui-card op__drafts">
      <div className="ui-card__head"><h2 className="ui-card__title">מוכן בשבילכם</h2><small className="ui-muted">טיוטות בלבד. אתם מחליטים אם ולמי לשלוח.</small></div>
      <ul>
        {a.drafts.map((d) => {
          const text = d.body.replaceAll('{קישור}', url)
          const people = Array.isArray((d.data as { people?: unknown }).people) ? (d.data as { people: { alias: string; group: string | null; points: number }[] }).people : []
          return (
            <li key={d.id}>
              <div><Badge tone={d.kind === 'whatsapp' ? 'spark' : d.kind === 'flyer' ? 'sky' : 'sun'}>{d.kind === 'whatsapp' ? 'וואטסאפ' : d.kind === 'flyer' ? 'פלייר' : 'תעודות'}</Badge> <b>{d.title}</b> <small className="ui-muted">{when(d.at)}</small></div>
              {d.kind === 'certificates' ? (
                people.length ? <ol className="op__certs">{people.map((p, i) => <li key={i}>{p.alias}{p.group ? ` · ${p.group}` : ''} · <span className="num">{p.points}</span> נקודות</li>)}</ol> : <p className="ui-muted">עוד אין משתתפים עם נקודות.</p>
              ) : <p className="op__draft" dir="auto">{text}</p>}
              <span className="op__acts">
                {d.kind === 'whatsapp' && <Btn size="sm" variant="soft" onClick={async () => toast((await copyText(text)) ? 'הטקסט הועתק' : 'לא הצלחנו להעתיק')}><Copy /> העתקה</Btn>}
                {d.kind === 'whatsapp' && <Btn size="sm" variant="ghost" href={link.dashboard(c.id, 'studio')} onClick={() => { try { localStorage.setItem('givemitz:studio-mode', 'message') } catch { /* private window */ } }}>נוסחים נוספים</Btn>}
                {d.kind === 'flyer' && <Btn size="sm" variant="soft" href={link.dashboard(c.id, 'studio')}>לסטודיו</Btn>}
                {d.kind === 'certificates' && <Btn size="sm" variant="soft" href={link.dashboard(c.id, 'insights/report')}>לדוח הסיום</Btn>}
                <IconBtn label={`הסרת הטיוטה ${d.title}`} onClick={() => onDismiss(d.id)}><X /></IconBtn>
              </span>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

const TRIGGERS = Object.keys(TRIGGER) as TriggerKind[]
const ACTIONS = Object.keys(ACTION) as ActionKind[]
const DAYS = ['א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ש']
const localInput = (iso?: unknown) => { const t = typeof iso === 'string' ? Date.parse(iso) : Date.now() + 36e5; const d = new Date(t - new Date(t).getTimezoneOffset() * 6e4); return d.toISOString().slice(0, 16) }

/** "When the campaign starts" is over in a campaign that already started: such a rule is saved but never runs. */
export function startPassed(c: Pick<Campaign, 'demo' | 'state' | 'startsAt'>, r: Pick<RuleInput, 'trigger' | 'triggerParams'>, now = Date.now()): boolean {
  if (c.demo || r.trigger !== 'campaign_start' || c.state === 'draft' || c.state === 'ready') return false
  return !(Date.parse(c.startsAt) + Number(r.triggerParams?.after_minutes ?? 0) * 6e4 > now)
}

/** A banner shows only while the "messages from the organizer" add-on is on. null = not known (then nothing is claimed). */
function useMessagesOn(id: string, ask: boolean): [boolean | null, () => Promise<void>] {
  const [on, setOn] = useState<boolean | null>(null)
  useEffect(() => {
    if (!ask) return
    let live = true
    api.features.list(id).then((l) => live && setOn(!!l.find((f) => f.id === 'announcements')?.enabled), () => live && setOn(null))
    return () => { live = false }
  }, [id, ask])
  return [on, async () => { setOn((await api.features.set(id, 'announcements', true)).enabled) }]
}

export function RuleEditor({ c, a, init, onClose, onSaved }: { c: Campaign; a: Automations; init: Partial<RuleInput>; onClose: () => void; onSaved: () => void }) {
  const toast = useToast()
  const au = opsFor(c)?.automations
  const [r, setR] = useState<RuleInput>({ name: init.name ?? '', trigger: init.trigger ?? 'campaign_start', triggerParams: { ...(init.triggerParams ?? {}) }, action: init.action ?? 'show_banner', actionParams: { ...(init.actionParams ?? {}) }, id: init.id, version: init.version })
  const [busy, setBusy] = useState(false)
  const [tried, setTried] = useState(false)
  const participant = PARTICIPANT_TRIGGERS.includes(r.trigger)
  const actions = ACTIONS.filter((x) => PARTICIPANT_ACTIONS.includes(x) === participant && (a.role === 'owner' || !OWNER_ONLY_ACTIONS.includes(x)) && (x !== 'grant_box' || a.caps.grantBox))
  const triggers = TRIGGERS.filter((t) => (t !== 'goal_reached' || a.caps.goal) && (t !== 'level_reached' || a.caps.levels > 1) && (t !== 'ranking_change' || a.caps.groups))
  const tp = (k: string, v: unknown) => setR({ ...r, triggerParams: { ...r.triggerParams, [k]: v } })
  const ap = (k: string, v: unknown) => setR({ ...r, actionParams: { ...r.actionParams, [k]: v } })
  const setTrigger = (t: TriggerKind) => { const p = PARTICIPANT_TRIGGERS.includes(t); const okAction = PARTICIPANT_ACTIONS.includes(r.action) === p; setR({ ...r, trigger: t, triggerParams: t === 'specific_day' ? { weekdays: [4], time: '20:00' } : t === 'goal_reached' ? { percent: 50 } : t === 'level_reached' ? { level: 1 } : t === 'activity_drop' ? { percent: 50 } : t === 'specific_time' ? { at: new Date(Date.now() + 864e5).toISOString() } : {}, ...(okAction ? {} : { action: p ? 'grant_bonus' : 'show_banner', actionParams: p ? { points: 5 } : { hours: 24 } }) }) }
  const err = ruleInputError({ ...r, name: r.name || 'x' })
  const [messagesOn, turnMessagesOn] = useMessagesOn(c.id, r.action === 'show_banner')
  const nameErr = tried && !r.name.trim() ? 'תנו שם' : null
  const save = async () => {
    setTried(true)
    if (!au || err || !r.name.trim()) return
    setBusy(true)
    try { await au.save(c.id, 'save', r); toast(r.id ? 'נשמר' : 'האוטומציה נוצרה'); onSaved() } catch (x) { toast(errorText(x), 'err') } finally { setBusy(false) }
  }
  const textField = (key: 'text' | 'template', max: number, rows = 2) => (
    <label className="ui-field"><span className="ui-field__label">{key === 'template' ? 'נוסח ההודעה' : 'הטקסט'}</span>
      <textarea className="ui-input" rows={rows} maxLength={max} value={String(r.actionParams[key] ?? '')} onChange={(e) => ap(key, e.target.value)} dir="auto" />
      <span className="ui-field__hint">אפשר להשתמש ב: {PLACEHOLDERS.join(' ')}{key === 'template' ? ' {קישור}' : ''}. בלי שמות משתתפים ובלי קישורים.</span>
    </label>
  )
  return (
    <Modal open onClose={onClose} title={r.id ? 'עריכת אוטומציה' : 'אוטומציה חדשה'} sub="שני צעדים: מתי, ומה קורה." width={620}
      foot={<><Btn variant="ghost" onClick={onClose}>ביטול</Btn><Btn variant="dark" busy={busy} onClick={save}>{r.id ? 'שמירה' : 'יצירה'}</Btn></>}>
      <div className="ui-stack op__editor">
        <label className="ui-field"><span className="ui-field__label">שם</span><input className="ui-input" value={r.name} maxLength={60} onChange={(e) => setR({ ...r, name: e.target.value })} placeholder="למשל: שעת כפל בחמישי" aria-invalid={!!nameErr} />{nameErr && <span className="ui-field__err" role="alert">{nameErr}</span>}</label>
        <fieldset className="op__step"><legend>1. מתי</legend>
          <select className="ui-input ui-select" aria-label="מתי" value={r.trigger} onChange={(e) => setTrigger(e.target.value as TriggerKind)}>
            {triggers.map((t) => <option key={t} value={t}>{TRIGGER[t].t}</option>)}
          </select>
          <p className="ui-field__hint">{TRIGGER[r.trigger].d}</p>
          {startPassed(c, r) && <Banner tone="warn">הקמפיין כבר התחיל, ולכן האוטומציה הזאת לא תרוץ. בחרו זמן אחר, למשל תאריך ושעה.</Banner>}
          {r.trigger === 'campaign_start' && <label className="ui-field"><span className="ui-field__label">כמה זמן אחרי ההתחלה (שעות)</span><input className="ui-input num" type="number" min={0} max={168} value={Number(r.triggerParams.after_minutes ?? 0) / 60} onChange={(e) => tp('after_minutes', Math.round(Number(e.target.value) * 60))} /></label>}
          {r.trigger === 'campaign_end' && <label className="ui-field"><span className="ui-field__label">כמה זמן לפני הסוף (שעות)</span><input className="ui-input num" type="number" min={0} max={168} value={Number(r.triggerParams.before_minutes ?? 0) / 60} onChange={(e) => tp('before_minutes', Math.round(Number(e.target.value) * 60))} /></label>}
          {r.trigger === 'specific_time' && <label className="ui-field"><span className="ui-field__label">תאריך ושעה</span><input className="ui-input" type="datetime-local" value={localInput(r.triggerParams.at)} onChange={(e) => tp('at', new Date(e.target.value).toISOString())} /></label>}
          {r.trigger === 'specific_day' && <>
            <div className="op__days" role="group" aria-label="ימים בשבוע">{DAYS.map((d, i) => { const on = ((r.triggerParams.weekdays as number[]) ?? []).includes(i); return <button key={d} type="button" className="ui-chip" aria-pressed={on} onClick={() => tp('weekdays', on ? (r.triggerParams.weekdays as number[]).filter((x) => x !== i) : [...((r.triggerParams.weekdays as number[]) ?? []), i].sort())}>{d}</button> })}</div>
            <label className="ui-field"><span className="ui-field__label">שעה (שעון ישראל)</span><input className="ui-input" type="time" value={String(r.triggerParams.time ?? '20:00')} onChange={(e) => tp('time', e.target.value)} /></label>
          </>}
          {r.trigger === 'goal_reached' && <select className="ui-input ui-select" aria-label="כמה מהיעד" value={Number(r.triggerParams.percent ?? 100)} onChange={(e) => tp('percent', Number(e.target.value))}>{[25, 50, 75, 100].map((p) => <option key={p} value={p}>{p === 100 ? 'כל היעד' : `${p}% מהיעד`}</option>)}</select>}
          {r.trigger === 'level_reached' && <select className="ui-input ui-select" aria-label="דרגה" value={Number(r.triggerParams.level ?? 1)} onChange={(e) => tp('level', Number(e.target.value))}>{(c.levels ?? []).slice(1).map((l, i) => <option key={i} value={i + 1}>{l.icon} {l.name}</option>)}</select>}
          {r.trigger === 'task_completed' && <select className="ui-input ui-select" aria-label="איזו משימה" value={String(r.triggerParams.mission_id ?? '')} onChange={(e) => setR({ ...r, triggerParams: e.target.value ? { mission_id: e.target.value } : {} })}><option value="">כל משימה</option>{c.tasks.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}</select>}
          {r.trigger === 'activity_drop' && <label className="ui-field"><span className="ui-field__label">ירידה של לפחות (%)</span><input className="ui-input num" type="number" min={20} max={90} step={10} value={Number(r.triggerParams.percent ?? 50)} onChange={(e) => tp('percent', Number(e.target.value))} /></label>}
        </fieldset>
        <fieldset className="op__step"><legend>2. מה קורה</legend>
          <select className="ui-input ui-select" aria-label="מה קורה" value={r.action} onChange={(e) => setR({ ...r, action: e.target.value as ActionKind, actionParams: e.target.value === 'grant_bonus' ? { points: 5 } : e.target.value === 'show_banner' ? { hours: 24 } : e.target.value === 'prepare_certificates' ? { top: 10 } : {} })}>
            {actions.map((x) => <option key={x} value={x}>{ACTION[x].t}</option>)}
          </select>
          <p className="ui-field__hint">{ACTION[r.action].d}</p>
          {(r.action === 'show_banner' || r.action === 'publish_message') && textField('text', 220)}
          {r.action === 'show_banner' && messagesOn === false && <Banner tone="warn" action={<Btn size="sm" variant="dark" onClick={() => { turnMessagesOn().then(() => toast('הודעות המנהל פועלות'), (x) => toast(errorText(x), 'err')) }}>להפעיל</Btn>}>הבאנר מופיע רק כשהתוספת "הודעות מנהל" פועלת. כרגע היא כבויה.</Banner>}
          {r.action === 'show_banner' && <label className="ui-field"><span className="ui-field__label">כמה שעות להציג</span><input className="ui-input num" type="number" min={1} max={72} value={Number(r.actionParams.hours ?? 24)} onChange={(e) => ap('hours', Number(e.target.value))} /></label>}
          {r.action === 'grant_box' && <BoxPick c={c} value={String(r.actionParams.box_id ?? '')} onChange={(id) => ap('box_id', id)} />}
          {r.action === 'grant_bonus' && <label className="ui-field"><span className="ui-field__label">נקודות (1 עד 500)</span><input className="ui-input num" type="number" min={1} max={500} value={Number(r.actionParams.points ?? 5)} onChange={(e) => ap('points', Number(e.target.value))} /></label>}
          {r.action === 'open_task' && <select className="ui-input ui-select" aria-label="איזו משימה לפתוח" value={String(r.actionParams.mission_id ?? '')} onChange={(e) => ap('mission_id', e.target.value)}><option value="">בחרו משימה</option>{c.tasks.map((t) => <option key={t.id} value={t.id}>{t.title}{t.active ? '' : ' (כבויה)'}</option>)}</select>}
          {r.action === 'prepare_whatsapp' && textField('template', 600, 4)}
          {r.action === 'prepare_flyer' && <label className="ui-field"><span className="ui-field__label">הערה לפלייר</span><input className="ui-input" maxLength={200} value={String(r.actionParams.note ?? '')} onChange={(e) => ap('note', e.target.value)} /></label>}
          {r.action === 'prepare_certificates' && <label className="ui-field"><span className="ui-field__label">כמה מובילים</span><input className="ui-input num" type="number" min={1} max={50} value={Number(r.actionParams.top ?? 10)} onChange={(e) => ap('top', Number(e.target.value))} /></label>}
          {r.action === 'double_hour' && <p className="ui-field__hint"><Clock size={14} /> נוצלו <span className="num">{a.doubleHour.used}</span> מתוך <span className="num">{a.doubleHour.max}</span>. אם כבר פתוחה שעת כפל, הפעם הזו תדולג.</p>}
        </fieldset>
        {tried && err && <p className="ui-field__err" role="alert">{err}</p>}
        <p className="op__preview"><b>בקיצור:</b> {describe(r, c.tasks, c.levels ?? [])}</p>
        {a.demo && <p className="ui-muted"><DemoBadge /> בהדגמה הכלל נשמר בדפדפן הזה.</p>}
      </div>
    </Modal>
  )
}
