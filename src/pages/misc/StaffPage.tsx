/**
 * Team member view (co-manager, group guide, viewer). Everything is scoped by the server (S42/S45):
 * a guide sees only their group; approving needs the 'review' permission and goes through the same approval path as the owner.
 */
import { ReturnLink } from '../../features/participant/ReturnLink'
import { count } from '../../lib/count'
import { useState } from 'react'
import { Qr } from '../../components/app/Qr'
import { Check, CheckCheck, Copy, Share2, ExternalLink, Inbox, RefreshCw, ShieldAlert, Users, WifiOff, X } from 'lucide-react'
import { api, type StaffQueueRow } from '../../api'
import { decideText, errorText, loadFailTitle } from '../../lib/errors'
import { link } from '../../lib/router'
import { useAsync } from '../../lib/useAsync'
import { ROLE_LABEL } from '../../domain/team'
import { AppBar } from '../../components/app/common'
import { Badge, Btn, Empty, Modal, Skel, StateScreen, ago, copyText, num, useToast, waHref } from '../../components/ui/kit'
import './misc.css'
// ---- ws-participant: a guide sees the private photo of a report in their own group (server-scoped) ----
import { Camera } from 'lucide-react'
import { ProofViewer } from '../../features/participant/OwnerCards'
// ---- ws-glue: boxes for staff with 'review' (grant inside their group, hand over prizes) ----
import { StaffBoxes } from '../../features/glue/StaffBoxes'
// ---- ws-schools: a teacher (guide with 'review') opens the roster screen ----
import { liveSchoolsAccepted } from '../../api/schools'
// ---- R80: a guide/teacher gives a few raffle tickets to their own group (when the manager switched it on) ----
import { StaffTickets, staffExtras } from '../../features/raffle/StaffTickets'

export function StaffPage({ id }: { id: string }) {
  const toast = useToast()
  const ov = useAsync(() => api.team.overview(id), [id])
  const canReview = !!ov.data?.permissions.includes('review')
  const [photo, setPhoto] = useState<StaffQueueRow | null>(null)
  const q = useAsync(() => (canReview ? api.team.queue(id) : Promise.resolve([] as StaffQueueRow[])), [id, canReview])
  const [busy, setBusy] = useState<string | null>(null)
  const [all, setAll] = useState(false)
  const [no, setNo] = useState<StaffQueueRow | null>(null) // refusing is final for the child: asked first

  const failed = ov.error ? loadFailTitle(ov.error) : null // C3: a network or server error is not "no access"
  if (ov.error) return <StateScreen alert icon={failed ? <WifiOff /> : <ShieldAlert />} color={failed ? 'sun' : 'coral'} title={failed ?? 'אין גישה לקמפיין הזה'} actions={<><Btn variant="dark" onClick={ov.reload}><RefreshCw /> לנסות שוב</Btn><Btn variant="ghost" href="#/campaigns">לקמפיינים שלי</Btn></>}>{errorText(ov.error)}</StateScreen>
  const o = ov.data
  const decide = async (row: StaffQueueRow, d: 'approved' | 'rejected') => {
    setBusy(row.id)
    try {
      const res = await api.reports.decide(id, [row.id], d)
      if (!res.retry.length) q.set((q.data ?? []).filter((x) => x.id !== row.id))
      ov.reload()
      const m = decideText(res, d); toast(m.text, m.tone)
    }
    catch (x) { toast(errorText(x), 'err') } finally { setBusy(null) }
  }

  /** everything on the list in one go, through the same path as the owner's "approve all" */
  const approveAll = async () => {
    const ids = (q.data ?? []).map((x) => x.id)
    setAll(false); setBusy('all')
    try {
      const done = new Set<string>()
      let last = { text: '', tone: 'ok' as 'ok' | 'err' | 'info' }
      for (let i = 0; i < ids.length; i += 50) {
        const part = ids.slice(i, i + 50), res = await api.reports.decide(id, part, 'approved')
        part.filter((x) => !res.retry.includes(x)).forEach((x) => done.add(x))
        last = decideText(res, 'approved') as typeof last
        q.set((q.data ?? []).filter((x) => !done.has(x.id)))
      }
      ov.reload()
      toast(done.size === ids.length ? `${count(done.size, 'דיווח אחד אושר', 'דיווחים אושרו')}` : last.text, done.size === ids.length ? 'ok' : last.tone)
    } catch (x) { toast(errorText(x), 'err'); q.reload(); ov.reload() } finally { setBusy(null) }
  }

  return (
    <div className="mx">
      <AppBar><Btn size="sm" variant="ghost" href="#/campaigns">הקמפיינים שלי</Btn></AppBar>
      <main className="container mx__list" aria-busy={!o}>
        <header className="mx__lh">
          <div>
            {o ? <h1>{o.name}</h1> : <Skel w={220} h={34} />}
            {o && <p className="mx__sub"><Badge tone="sky">{ROLE_LABEL[o.role].t}</Badge> {o.groupId ? (o.groupName ? <>הקבוצה שלכם: <b>{o.groupName}</b>. רק אותה רואים כאן.</> : 'אתם רואים את הקבוצה שלכם בלבד.') : 'אתם רואים את כל הקמפיין.'}</p>}
          </div>
          {o && <Btn variant="ghost" href={link.campaign(o.slug)}><ExternalLink /> לדף הקמפיין</Btn>}
          {o && canReview && o.groupId && (!o.orgKind || o.orgKind === 'school') && liveSchoolsAccepted() && <Btn href={`#/teach/${id}`}>מסך המורה</Btn>}{/* ws-schools */}
        </header>

        <div className="sf__stats">
          {[['משתתפים', o?.participants], ['נקודות', o?.points], ['ממתינים לאישור', o?.pending]].map(([t, v]) => (
            <div key={t as string} className="ui-card sf__stat">{o ? <b className="num">{num(v as number)}</b> : <Skel w={60} h={30} />}<small>{t as string}</small></div>
          ))}
        </div>

        {o?.groupId && <MyGroup id={id} slug={o.slug} groupId={o.groupId} name={o.groupName} campaign={o.name} canReview={!!canReview} />}
        <section className="ui-card ui-stack">
          <div className="ui-card__head"><h2 className="ui-card__title">דיווחים שממתינים לאישור</h2>
            {canReview && (q.data?.length ?? 0) > 1 && <Btn size="sm" variant="dark" busy={busy === 'all'} onClick={() => setAll(true)}><CheckCheck /> אישור הכול ({num(q.data!.length)})</Btn>}</div>
          {!o || (canReview && q.loading) ? <><Skel h={52} /><Skel h={52} /></>
            : !canReview ? <Empty icon={<Users />} title="צפייה בלבד">התפקיד שלכם לא כולל אישור דיווחים. אפשר לבקש מהמארגנים להרחיב אותו.</Empty>
            : q.error ? <Empty alert icon={<RefreshCw />} title="לא הצלחנו לטעון" action={<Btn variant="dark" onClick={q.reload}>לנסות שוב</Btn>}>{errorText(q.error)}</Empty>
            : !q.data?.length ? <Empty icon={<Inbox />} title="אין דיווחים שממתינים">כשמשתתף ידווח על משימה שדורשת אישור, היא תופיע כאן.</Empty>
            : (
              <ul className="sf__q">
                {q.data.map((r) => (
                  <li key={r.id}>
                    <div><b>{r.alias}</b><small>{r.task}{r.quantity > 1 ? ` × ${r.quantity}` : ''} · {ago(Date.parse(r.at))}</small></div>
                    <span className="sf__acts">
                      {r.hasProof && <Btn size="sm" variant="ghost" onClick={() => setPhoto(r)} aria-label={`התמונה בדיווח של ${r.alias}`}><Camera /> תמונה</Btn>}
                      <Btn size="sm" variant="ghost" disabled={busy === r.id || busy === 'all'} onClick={() => setNo(r)} aria-label={`דחייה של הדיווח של ${r.alias}`}><X /> דחייה</Btn>
                      <Btn size="sm" variant="dark" busy={busy === r.id} disabled={busy === 'all'} onClick={() => decide(r, 'approved')} aria-label={`אישור הדיווח של ${r.alias}`}><Check /> אישור</Btn>
                    </span>
                  </li>
                ))}
              </ul>
            )}
        </section>
        {o && canReview && <StaffBoxes campaignId={id} demo={api.mode === 'demo'} groupId={o.groupId} />}{/* ws-glue */}
        {o?.groupId && o.runId && staffExtras() && <StaffTickets campaignId={id} runId={o.runId} x={staffExtras()!} />}{/* R80 */}
      </main>
      <Modal open={!!no} onClose={() => setNo(null)} title="לדחות את הדיווח?" sub={no ? `${no.alias} · ${no.task}` : undefined} width={420} foot={<><Btn variant="ghost" onClick={() => setNo(null)}>ביטול</Btn><Btn variant="danger" onClick={() => { const r = no!; setNo(null); void decide(r, 'rejected') }}>דחייה</Btn></>}>
        <p>המשתתף יראה שהדיווח לא אושר, והנקודות לא ייספרו. אפשר לדווח שוב.</p>
      </Modal>
      <Modal open={all} onClose={() => setAll(false)} title={`לאשר ${count(q.data?.length ?? 0, 'דיווח אחד', 'דיווחים')}?`} width={420} foot={<><Btn variant="ghost" onClick={() => setAll(false)}>ביטול</Btn><Btn variant="dark" onClick={() => void approveAll()}>אישור הכול</Btn></>}>
        <p>הנקודות ייכנסו מיד ל{o?.groupId ? 'קבוצה שלכם' : 'קמפיין'}.{(q.data ?? []).some((r) => r.hasProof) ? ' יש ברשימה דיווחים עם תמונה, כדאי להציץ בהם קודם.' : ''}</p>
      </Modal>
      <ProofViewer c={{ id, demo: false }} reportId={photo?.id ?? null} who={photo?.alias} onClose={() => setPhoto(null)} />
    </div>
  )
}

/** What the head of one school, branch or tribe needs: a link and a code that lead straight into their group, and who has joined. */
function MyGroup({ id, slug, groupId, name, campaign, canReview }: { id: string; slug: string; groupId: string; name?: string; campaign: string; canReview: boolean }) {
  const toast = useToast()
  const [show, setShow] = useState(false)
  const [lost, setLost] = useState<{ id: string; name: string } | null>(null)
  const people = useAsync(() => (show && api.team.people ? api.team.people(id) : Promise.resolve(null)), [id, show])
  const url = link.shareUrl(slug, groupId), who = name ?? 'קבוצה שלנו'
  return (
    <section className="ui-card ui-stack" aria-labelledby="sf-g">
      <h2 id="sf-g" className="ui-card__title">{name ? `הקישור של ${name}` : 'הקישור של הקבוצה שלכם'}</h2>
      <p className="ui-muted">מי שנכנס מהקישור הזה מצטרף ישר לקבוצה שלכם.</p>
      <div className="ui-row">
        <Btn variant="wa" href={waHref(`הצטרפו ל${who} בקמפיין "${campaign}" 🙌\n${url}`)}><Share2 /> שליחה ב-WhatsApp</Btn>
        <Btn variant="ghost" onClick={async () => toast((await copyText(url)) ? 'הקישור הועתק' : 'לא הצלחנו להעתיק', 'ok')}><Copy /> העתקת הקישור</Btn>
        {api.team.people && <Btn variant="ghost" aria-expanded={show} onClick={() => setShow((x) => !x)}><Users /> {show ? 'הסתרה' : 'קוד QR ומי הצטרף'}</Btn>}
      </div>
      {show && <>
        <Qr value={url} label={`קוד QR ל${who}`} fileName={`givemitz-${slug}-${groupId.slice(0, 8)}`} />
        {people.loading ? <Skel h={44} /> : people.error ? <p role="alert">{errorText(people.error)}</p> : !people.data?.length ? <p>עוד אף אחד לא הצטרף.</p> : <>
          <b>{count(people.data.length, 'משתתף אחד', 'משתתפים')}</b>
          {canReview && <p className="ui-field__hint">מישהו החליף או איבד טלפון? לחצו על השם שלו.</p>}
          <ul className="sf__ppl">{people.data.map((p) => <li key={p.id}>{canReview ? <button type="button" aria-pressed={lost?.id === p.id} onClick={() => setLost((x) => (x?.id === p.id ? null : { id: p.id, name: p.name }))}>{p.name}</button> : p.name}</li>)}</ul>
          {lost && <div className="ui-stack"><b>{lost.name}</b><ReturnLink key={lost.id} c={{ id, slug, name: campaign, demo: false }} who={lost} /></div>}
        </>}
      </>}
    </section>
  )
}
