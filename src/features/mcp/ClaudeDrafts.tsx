/**
 * ws-mcp: "טיוטות מ-Claude" inbox. Drafts that Claude prepared through the GiveMitz MCP connector wait here for the
 * manager. Nothing in a draft acts by itself: Apply runs the app's normal path (apply.ts), Dismiss removes it from the list.
 * Draft texts are rendered as plain React text (never as HTML or links). RTL, 360px and up, keyboard and screen reader.
 *  - campaign mode (dashboard overview): drafts for this campaign
 *  - account mode (my campaigns): new-campaign drafts
 * Hidden when the deployment has no inbox (not accepted / R66 not applied) or when there is nothing to show.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { Bot, Check, Copy, MessageCircle, X } from 'lucide-react'
import type { Campaign } from '../../domain/app'
import { Badge, Banner, Btn, DemoBadge, Skel, copyText, useToast, waHref } from '../../components/ui/kit'
import { errorText } from '../../lib/errors'
import { go, link } from '../../lib/router'
import { ForbiddenError, RejectedError, UnavailableError } from '../../api/contracts'
import { KIND_LABEL, mcpDraftsAccount, mcpDraftsFor, type McpDraft, type McpDraftsApi } from '../../api/mcpDrafts'
import { applyAutomations, applyAvailable, applyBoxes, applyCampaign, boxPlanOf, briefsOf, draftText, messagesOf, rulesOf, type ApplyOutcome } from './apply'
import './mcp.css'

type Load = { status: 'loading' } | { status: 'hidden' } | { status: 'error'; message: string } | { status: 'ready'; drafts: McpDraft[] }
const APPLY_LABEL: Record<McpDraft['kind'], string> = {
  campaign: 'יצירת הקמפיין כטיוטה', automations: 'הוספת האוטומציות (מושהות)', boxes: 'יצירת התיבות (כבויות)', flyer_brief: 'העתקה וסימון כבוצע', whatsapp_pack: 'סימון כבוצע',
}
// not provided here, or not this person's inbox (a guide): the inbox is simply not shown
const unavailable = (e: unknown) => e instanceof UnavailableError || e instanceof ForbiddenError || (e instanceof RejectedError && (e.code === 'MODULE_LOCKED' || e.code === 'MODULE_NOT_CONNECTED' || e.code === 'FORBIDDEN'))
const when = (iso: string) => { const t = Date.parse(iso); return Number.isFinite(t) ? new Date(t).toLocaleString('he-IL', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }) : '' }

export function ClaudeDrafts({ campaign }: { campaign?: Pick<Campaign, 'id' | 'demo' | 'name'> }) {
  const api: McpDraftsApi | null = campaign ? mcpDraftsFor(campaign) : mcpDraftsAccount()
  const cid = campaign ? campaign.id : null
  const [load, setLoad] = useState<Load>(api ? { status: 'loading' } : { status: 'hidden' })
  const [live, setLive] = useState('')
  const head = useRef<HTMLHeadingElement>(null)
  const refresh = useCallback(async () => {
    if (!api) return setLoad({ status: 'hidden' })
    try { setLoad({ status: 'ready', drafts: await api.list(cid) }) } catch (e) { setLoad(unavailable(e) ? { status: 'hidden' } : { status: 'error', message: errorText(e) }) }
  }, [api, cid])
  useEffect(() => { void refresh() }, [refresh])

  if (!api || load.status === 'hidden') return null
  if (load.status === 'loading') return <section className="mcp ui-card" aria-busy="true" aria-label="טיוטות מ-Claude"><Skel h={22} w="40%" /><Skel h={64} /></section>
  if (load.status === 'error') return <section className="mcp ui-card" aria-labelledby="mcp-h"><h2 id="mcp-h" className="ui-card__title"><Bot aria-hidden="true" /> טיוטות מ-Claude</h2><Banner tone="warn" action={<Btn size="sm" variant="ghost" onClick={() => void refresh()}>ניסיון חוזר</Btn>}>לא הצלחנו לטעון את הטיוטות. {load.message}</Banner></section>
  const pending = load.drafts.filter((d) => d.status === 'pending')
  const decided = load.drafts.filter((d) => d.status !== 'pending').slice(0, 5)
  if (!pending.length && !decided.length) return null
  const demo = api.mode === 'demo' || load.drafts.some((d) => d.demo)
  const onDone = (d: McpDraft, msg: string) => { setLoad({ status: 'ready', drafts: load.drafts.map((x) => (x.id === d.id ? d : x)) }); setLive(msg); head.current?.focus() }

  return (
    <section className="mcp ui-card" aria-labelledby="mcp-h">
      <div className="mcp__top">
        <h2 id="mcp-h" className="ui-card__title" tabIndex={-1} ref={head}><Bot aria-hidden="true" /> טיוטות מ-Claude {pending.length > 0 && <Badge tone="sky">{pending.length} ממתינות</Badge>}</h2>
        {demo && <DemoBadge>דוגמה</DemoBadge>}
      </div>
      <p className="ui-card__sub">{demo ? 'כך ייראו טיוטות ש-Claude מכין כשמחברים אותו לחשבון. ' : ''}Claude מכין טיוטות בלבד. שום דבר לא פורסם, נשלח או הופעל עד שתלחצו כאן.</p>
      <p className="sr-only" aria-live="polite">{live}</p>
      {pending.length === 0 ? <p className="ui-muted">אין טיוטות שממתינות לך.</p> : (
        <ul className="mcp__list">{pending.map((d) => <li key={d.id}><DraftCard d={d} api={api} campaign={campaign ?? null} onDone={onDone} /></li>)}</ul>
      )}
      {decided.length > 0 && (
        <details className="mcp__past"><summary>טופלו לאחרונה ({decided.length})</summary>
          <ul>{decided.map((d) => <li key={d.id}><span>{KIND_LABEL[d.kind]}: {d.title}</span> <Badge tone={d.status === 'applied' ? 'spark' : 'ink'}>{d.status === 'applied' ? 'הוחלה' : 'נדחתה'}</Badge>
            {d.kind === 'campaign' && d.appliedRef && <a className="ui-link" href={link.dashboard(d.appliedRef)}>לקמפיין</a>}</li>)}</ul>
        </details>
      )}
    </section>
  )
}

function DraftCard({ d, api, campaign, onDone }: { d: McpDraft; api: McpDraftsApi; campaign: Pick<Campaign, 'id' | 'demo'> | null; onDone: (d: McpDraft, msg: string) => void }) {
  const toast = useToast()
  const [busy, setBusy] = useState<'apply' | 'dismiss' | null>(null)
  const [confirm, setConfirm] = useState(false)
  const [outcome, setOutcome] = useState<ApplyOutcome | null>(null)
  const blocked = applyAvailable(d, campaign)
  const apply = async () => {
    setBusy('apply')
    try {
      let out: ApplyOutcome
      if (d.kind === 'campaign') out = await applyCampaign(d)
      else if (d.kind === 'automations' && campaign) out = await applyAutomations(d, campaign)
      else if (d.kind === 'boxes' && campaign) out = await applyBoxes(d, campaign)
      else { const ok = d.kind === 'flyer_brief' ? await copyText(draftText(d)) : true; out = { done: 1, skipped: 0, failed: [], note: ok ? (d.kind === 'flyer_brief' ? 'התקציר הועתק. אפשר להדביק אותו בסטודיו.' : 'סומן כבוצע.') : 'לא הצלחנו להעתיק. סמנו והעתיקו ידנית.' } }
      setOutcome(out)
      if (out.done === 0 && (out.failed.length || d.kind !== 'campaign')) { toast(out.failed.length ? `לא נשמר: ${out.failed.join(', ')}` : 'הכול כבר קיים בקמפיין. לא נוצר דבר חדש.', out.failed.length ? 'err' : undefined); if (out.failed.length) return }
      const x = await api.decide(d.id, 'applied', out.refId)
      toast(out.note)
      onDone(x, `${d.title}: הוחלה. ${out.note}`)
      if (d.kind === 'campaign' && out.refId) go(link.dashboard(out.refId))
    } catch (e) { toast(errorText(e), 'err') } finally { setBusy(null) }
  }
  const dismiss = async () => {
    setBusy('dismiss')
    try { const x = await api.decide(d.id, 'dismissed'); onDone(x, `${d.title}: נדחתה.`) } catch (e) { toast(errorText(e), 'err') } finally { setBusy(null); setConfirm(false) }
  }
  return (
    <article className="mcp__card" aria-labelledby={`mcp-t-${d.id}`}>
      <header className="mcp__ch">
        <span className="mcp__kind">{KIND_LABEL[d.kind]}</span>
        <h3 id={`mcp-t-${d.id}`}>{d.title}</h3>
        <small className="mcp__meta">{when(d.createdAt)}{d.mine ? '' : ' · דרך חיבור Claude של מנהל אחר'}</small>
      </header>
      {d.summary && <p className="mcp__sum">{d.summary}</p>}
      {d.prompt && <p className="mcp__prompt"><b>הבקשה שלך: </b>{d.prompt}</p>}
      <details className="mcp__details"><summary>מה בטיוטה</summary><DraftBody d={d} /></details>
      {blocked && <p className="mcp__note" role="note">{blocked}</p>}
      {outcome && outcome.failed.length > 0 && <p className="mcp__note" role="alert">לא נשמרו: {outcome.failed.join(', ')}</p>}
      <div className="mcp__acts">
        {!confirm ? (<>
          <Btn size="sm" variant="primary" onClick={() => void apply()} busy={busy === 'apply'} disabled={!!busy || !!blocked}><Check aria-hidden="true" /> {APPLY_LABEL[d.kind]}</Btn>
          <Btn size="sm" variant="ghost" onClick={() => setConfirm(true)} disabled={!!busy}><X aria-hidden="true" /> דחייה</Btn>
        </>) : (<>
          <span className="mcp__ask">לדחות את הטיוטה? היא תוסר מהרשימה.</span>
          <Btn size="sm" variant="dark" onClick={() => void dismiss()} busy={busy === 'dismiss'} disabled={!!busy}>כן, לדחות</Btn>
          <Btn size="sm" variant="ghost" onClick={() => setConfirm(false)} disabled={!!busy}>חזרה</Btn>
        </>)}
      </div>
    </article>
  )
}

/** The draft's content as plain text lists. Strings are rendered by React (escaped); links are never created from them. */
function DraftBody({ d }: { d: McpDraft }) {
  const toast = useToast()
  if (d.kind === 'campaign') {
    const b = (d.payload.blueprint ?? {}) as { days?: number; tasks?: { title: string; points: number }[]; levels?: { name: string }[]; groups?: { name: string }[]; goal?: { label: string; target: number } | null }
    return (<dl className="mcp__dl">
      <dt>משך</dt><dd>{b.days ?? '–'} ימים</dd>
      {b.goal && <><dt>יעד</dt><dd>{b.goal.target.toLocaleString('he-IL')} {b.goal.label}</dd></>}
      {b.groups?.length ? <><dt>קבוצות</dt><dd>{b.groups.map((g) => g.name).join(' · ')}</dd></> : null}
      <dt>משימות</dt><dd><ul>{(b.tasks ?? []).map((t, k) => <li key={k}>{t.title} <small>({t.points} נק׳)</small></li>)}</ul></dd>
      {b.levels?.length ? <><dt>דרגות</dt><dd>{b.levels.map((l) => l.name).join(' ← ')}</dd></> : null}
    </dl>)
  }
  if (d.kind === 'automations') return <ul className="mcp__ul">{rulesOf(d).map((s, k) => <li key={k}><b>{s.title ?? s.rule.name}</b>{s.why && <small>{s.why}</small>}</li>)}</ul>
  if (d.kind === 'boxes') return <ul className="mcp__ul">{(boxPlanOf(d)?.items ?? []).map((i, k) => <li key={k}><b>{i.title}</b><small>נפתחת בדרגת {i.levelName}: {i.content}</small></li>)}</ul>
  if (d.kind === 'flyer_brief') return <ul className="mcp__ul">{briefsOf(d).map((b, k) => <li key={k}><span className="mcp__sw" style={{ background: /^#[0-9a-f]{6}$/i.test(b.palette?.bg ?? '') ? b.palette.bg : undefined }} aria-hidden="true" /><b>{b.headline}</b><small>{b.sub} · {b.badge}</small></li>)}</ul>
  return (
    <ul className="mcp__msgs">{messagesOf(d).map((m, k) => (
      <li key={k}><p>{m.text}</p>
        <span className="mcp__msgacts">
          <Btn size="sm" variant="ghost" onClick={async () => toast((await copyText(m.text)) ? 'הועתק' : 'לא הצלחנו להעתיק', undefined)}><Copy aria-hidden="true" /> העתקה</Btn>
          <Btn size="sm" variant="ghost" href={waHref(m.text)} aria-label="פתיחה בוואטסאפ לשליחה ידנית"><MessageCircle aria-hidden="true" /> וואטסאפ</Btn>
        </span>
      </li>))}</ul>
  )
}
