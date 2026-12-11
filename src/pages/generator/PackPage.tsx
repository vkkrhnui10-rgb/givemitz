/**
 * Message pack + certificates (#/pack/<campaignId>), owner only. Per-day WhatsApp messages with the REAL campaign link,
 * copy buttons and a share preview; participation certificates per participant or per group, as a text file or a
 * printable page. Nothing is sent from here: "שיתוף" opens WhatsApp with the text for the manager to send.
 * Texts come from the campaign's saved plan (R57); without one they are built from the campaign settings (labelled).
 */
import { useMemo, useState } from 'react'
import { Copy, Download, Printer, Share2 } from 'lucide-react'
import { api } from '../../api'
import type { Campaign } from '../../domain/app'
import type { ParticipantRow } from '../../api/contracts'
import { generatorApi, type CampaignPlan } from '../../api/generator'
import { AppBar } from '../../components/app/common'
import { Badge, Banner, Btn, Empty, StateScreen, copyText, useToast, waHref } from '../../components/ui/kit'
import { link } from '../../lib/router'
import { useAsync } from '../../lib/useAsync'
import { errorText } from '../../lib/errors'
import { normalize } from '../../features/generator/validate'
import { fillCertificate, withLink } from '../../features/generator/messages'
import type { Certificate, MessagePack } from '../../features/generator/types'
import './generator.css'

type Loaded = { campaign: Campaign; plan: CampaignPlan | null; derived: boolean; messages: MessagePack; certificate: Certificate }

/** A pack from the saved plan, or one built from the campaign's own settings (no plan saved). */
export function packFor(c: Campaign, plan: CampaignPlan | null): Omit<Loaded, 'campaign' | 'plan'> {
  const base = normalize({ schema: 1, name: c.name, description: c.description, days: Math.max(1, Math.round((c.durationHours || 72) / 24)), competition: c.competition, groups: c.groups, goal: c.goal ?? null,
    tasks: c.tasks.filter((t) => t.active).slice(0, 12).map((t) => ({ kind: t.kind, title: t.title, points: t.points, repeat: t.repeat, dailyLimit: t.dailyLimit, approval: t.approval, special: t.special })), levels: c.levels ?? [], prizes: c.prizes ?? [] })
  const m = plan?.messages && Array.isArray(plan.messages.daily) ? plan.messages : null
  return { derived: !m, messages: m ?? base.messages, certificate: plan?.certificate?.body ? plan.certificate : base.certificate }
}

export function PackPage({ id }: { id: string }) {
  const toast = useToast()
  const data = useAsync(async (): Promise<Loaded | null> => {
    const c = await api.campaigns.get(id)
    if (!c) return null
    const gen = generatorApi()
    let plan: CampaignPlan | null = null
    try { if (gen && (await gen.capabilities()).plan) plan = (await gen.readPlan(id)).plan } catch { plan = null }
    return { campaign: c, plan, ...packFor(c, plan) }
  }, [id])
  const people = useAsync<ParticipantRow[]>(() => api.participants(id).catch(() => []), [id])
  const [showPoints, setShowPoints] = useState(false)
  const [mode, setMode] = useState<'people' | 'groups'>('people')

  if (data.loading) return <div className="gn"><AppBar /><main className="gn__main container" aria-busy="true"><p className="gn-meta">טוענים…</p></main></div>
  if (data.error) return <StateScreen icon={<Share2 />} title="לא הצלחנו לטעון" actions={<Btn variant="dark" onClick={data.reload}>לנסות שוב</Btn>}>{errorText(data.error)}</StateScreen>
  if (!data.data) return <StateScreen icon={<Share2 />} title="הקמפיין לא נמצא" actions={<Btn variant="dark" href="#/campaigns">הקמפיינים שלי</Btn>}>אולי אין לכם הרשאה לקמפיין הזה.</StateScreen>
  const { campaign: c, messages, certificate, derived } = data.data
  const url = link.shareUrl(c.slug)
  const all = [{ k: 'opening', t: 'פתיחה', text: messages.opening }, ...messages.daily.map((d) => ({ k: `d${d.day}`, t: `יום ${d.day}`, text: d.text })), { k: 'reminder', t: 'תזכורת', text: messages.reminder }, { k: 'closing', t: 'סיום', text: messages.closing }]
    .map((m) => ({ ...m, text: withLink(m.text, url) }))
  const groupName = (gid?: string) => c.groups.find((g) => g.id === gid)?.name

  return (
    <div className="gn gn--pack">
      <AppBar><Btn size="sm" variant="ghost" href={link.dashboard(c.id)}>חזרה לדשבורד</Btn></AppBar>
      <main className="gn__main container">
        <header className="ui-page-head gn__head">
          <div className="ui-page-head__t">
          <h1>הודעות ותעודות: {c.name}</h1>
          <p className="ui-page-head__sub">מעתיקים, או פותחים את וואטסאפ עם הטקסט מוכן. שום דבר לא נשלח מכאן.</p>
          <div className="gn__badges">{derived && <Badge tone="sun">נבנה מהגדרות הקמפיין (אין תוכנית שמורה)</Badge>}
          {c.demo && <Badge tone="demo">מצב הדגמה</Badge>}</div>
          </div>
        </header>

        <section className="gn-result no-print" aria-labelledby="pk-msgs">
          <h2 id="pk-msgs">הודעות וואטסאפ ({all.length})</h2>
          <ul className="gn-msgs gn-msgs--pack">
            {all.map((m) => (
              <li key={m.k}>
                <h3>{m.t}</h3>
                <div className="gn-wa" aria-label={`תצוגה מקדימה: ${m.t}`}><div className="gn-bubble">{m.text}</div></div>
                <div className="gn-row">
                  <Btn size="sm" variant="ghost" onClick={async () => toast((await copyText(m.text)) ? 'הועתק' : 'לא הצלחנו להעתיק', 'ok')}><Copy aria-hidden="true" /> העתקה</Btn>
                  <Btn size="sm" variant="wa" href={waHref(m.text)} aria-label={`פתיחה בוואטסאפ: ${m.t}`}><Share2 aria-hidden="true" /> וואטסאפ</Btn>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section className="ui-card gn-result" aria-labelledby="pk-cert">
          <h2 id="pk-cert" className="no-print">תעודות השתתפות</h2>
          <div className="gn-row no-print">
            <fieldset className="ui-chips" aria-label="תעודות למי">
              <button type="button" className="ui-chip" aria-pressed={mode === 'people'} onClick={() => setMode('people')}>לכל משתתף</button>
              {c.groups.length > 0 && <button type="button" className="ui-chip" aria-pressed={mode === 'groups'} onClick={() => setMode('groups')}>לכל קבוצה</button>}
            </fieldset>
            <label className="gn-check"><input type="checkbox" checked={showPoints} onChange={(e) => setShowPoints(e.target.checked)} /> להציג נקודות בתעודה</label>
          </div>
          <Certs c={c} cert={certificate} mode={mode} showPoints={showPoints} people={people.data ?? []} loading={people.loading} groupName={groupName} />
        </section>
      </main>
    </div>
  )
}

function Certs({ c, cert, mode, showPoints, people, loading, groupName }: { c: Campaign; cert: Certificate; mode: 'people' | 'groups'; showPoints: boolean; people: ParticipantRow[]; loading: boolean; groupName: (g?: string) => string | undefined }) {
  const texts = useMemo(() => mode === 'groups'
    ? c.groups.map((g) => ({ key: g.id, text: fillCertificate(cert, { group: g.name, points: people.filter((p) => p.groupId === g.id).reduce((s, p) => s + p.approvedPoints, 0), showPoints }, true) }))
    : people.map((p) => ({ key: p.profileId, text: fillCertificate(cert, { name: p.name, group: groupName(p.groupId), points: p.approvedPoints, showPoints }) })), [c, cert, mode, showPoints, people, groupName])
  if (loading) return <p className="gn-meta" aria-busy="true">טוענים משתתפים…</p>
  if (!texts.length) return <Empty icon={<Printer />} title={mode === 'groups' ? 'אין קבוצות' : 'עוד אין משתתפים'}>התעודות נוצרות מהמשתתפים הרשומים. אפשר לחזור לכאן בסוף הקמפיין.</Empty>
  const download = () => {
    const blob = new Blob([texts.map((t) => t.text).join('\n\n----------\n\n')], { type: 'text/plain;charset=utf-8' })
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `certificates-${c.slug}.txt`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }
  return (
    <>
      <div className="gn-row no-print">
        <Btn size="sm" variant="dark" onClick={download}><Download aria-hidden="true" /> הורדה כקובץ טקסט</Btn>
        <Btn size="sm" variant="ghost" onClick={() => window.print()}><Printer aria-hidden="true" /> הדפסה</Btn>
        <span className="gn-meta">{texts.length} תעודות</span>
      </div>
      {showPoints && <Banner tone="info">נקודות בתעודה הן הנקודות המאושרות בשרת ברגע הטעינה.</Banner>}
      <ol className="gn-certs">{texts.map((t) => <li key={t.key} className="gn-cert gn-cert--print"><pre>{t.text}</pre></li>)}</ol>
    </>
  )
}
