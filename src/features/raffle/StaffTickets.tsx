/**
 * R80: a guide or teacher gives a few raffle tickets to people in their own group (when the manager switched it on).
 * The server decides everything: the group, 1..5 per grant, 5 a day per person from one giver, 30 a day per giver,
 * the 1000 cap per person. The screen only shows what is left and sends one grant at a time with a request id
 * (a retry after an unknown answer is the SAME grant).
 */
import { count } from '../../lib/count'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Search, Ticket } from 'lucide-react'
import { api } from '../../api'
import { ForbiddenError, UnavailableError } from '../../api/contracts'
import { liveExtrasAccepted, type ExtrasApi, type StaffTicketView } from '../../api/extras'
import { errorText } from '../../lib/errors'
import { Banner, Btn, Modal, Skel, num, useToast } from '../../components/ui/kit'
import './raffle.css'

const REASONS = ['השתתפות פעילה', 'עזרה לחבר', 'התנדבות', 'הגיע בזמן', 'מאמץ מיוחד']
const word = (n: number) => (n === 1 ? 'כרטיס אחד' : `${num(n)} כרטיסים`)
const newId = () => crypto.randomUUID()

/** The live extras API when this build accepted it (null in the demo build or before acceptance: the card is not shown). */
export function staffExtras(): ExtrasApi | null {
  return liveExtrasAccepted() ? ((api as typeof api & { extras?: ExtrasApi }).extras ?? null) : null
}

/** For screens that do not hold the run id (the teacher screen): reads it from the team view (R81). Nothing before R81. */
export function StaffTicketsAuto({ campaignId }: { campaignId: string }) {
  const x = staffExtras()
  const [run, setRun] = useState<string | null>(null)
  useEffect(() => { if (x) api.team.overview(campaignId).then((o) => setRun(o.groupId && o.runId ? o.runId : null), () => setRun(null)) }, [campaignId, x])
  return x && run ? <StaffTickets campaignId={campaignId} runId={run} x={x} /> : null
}

export function StaffTickets({ campaignId, runId, x }: { campaignId: string; runId: string; x: ExtrasApi }) {
  const toast = useToast()
  const [v, setV] = useState<StaffTicketView | null>(null)
  const [state, setState] = useState<'loading' | 'ok' | 'hidden' | 'err'>('loading')
  const [err, setErr] = useState('')
  const [q, setQ] = useState('')
  const [who, setWho] = useState<StaffTicketView['rows'][number] | null>(null)
  const load = useMemo(() => () => {
    x.staffTickets(campaignId, runId).then((r) => { setV(r); setState('ok') }, (e) => {
      // not a guide with a group (co-manager, viewer) or the route is not deployed: nothing to show here
      if (e instanceof ForbiddenError || e instanceof UnavailableError) setState('hidden')
      else { setErr(errorText(e)); setState('err') }
    })
  }, [campaignId, runId, x])
  useEffect(load, [load])
  if (state === 'hidden') return null
  const rows = (v?.rows ?? []).filter((r) => !q.trim() || r.name.includes(q.trim()))
  return (
    <section className="ui-card ui-stack st" aria-labelledby="st-h">
      <h2 id="st-h" className="ui-card__title"><Ticket aria-hidden="true" /> כרטיסי הגרלה לקבוצה שלי</h2>
      {state === 'loading' ? <><Skel h={20} w={220} /><Skel h={52} /><Skel h={52} /></>
      : state === 'err' ? <Banner tone="danger" action={<Btn size="sm" variant="ghost" onClick={load}>לנסות שוב</Btn>}>{err}</Banner>
      : v && !v.enabled ? <p className="st__note">מנהל הקמפיין עוד לא הפעיל את האפשרות לתת כרטיסים. כשיפעיל, תוכלו לתת כאן כרטיסים למשתתפים בקבוצה שלכם.</p>
      : v && (
        <>
          <p className="st__left" aria-live="polite">{v.leftToday === 1 ? 'נשאר' : 'נשארו'} לך היום <b>{count(v.leftToday, 'כרטיס אחד', 'כרטיסים')}</b> לתת · עד {v.perStudentDay} לכל משתתף</p>
          {v.rows.length > 12 && (
            <label className="ui-field st__search"><span className="ui-field__label">חיפוש לפי שם</span>
              <span className="st__searchbox"><Search aria-hidden="true" /><input className="ui-input" type="search" maxLength={40} value={q} onChange={(e) => setQ(e.target.value)} /></span></label>
          )}
          {!v.rows.length ? <p className="st__note">עוד אין משתתפים בקבוצה שלכם.</p> : !rows.length ? <p className="st__note">אין שם שמתאים לחיפוש.</p> : (
            <ul className="st__list">
              {rows.map((r) => {
                const room = Math.min(v.perStudentDay - r.mineToday, v.leftToday)
                return (
                  <li key={r.profileId} className="st__row">
                    <span className="st__name">{r.name}</span>
                    <small className="st__meta">{r.manual ? `${word(r.manual)} מצוות הקמפיין` : 'עוד בלי כרטיסים מהצוות'}{r.mineToday ? ` · ממך היום ${r.mineToday}` : ''}</small>
                    <Btn size="sm" variant={room > 0 ? 'dark' : 'ghost'} disabled={room <= 0} onClick={() => setWho(r)} aria-label={`לתת כרטיסים ל${r.name}`}><Ticket /> לתת</Btn>
                  </li>
                )
              })}
            </ul>
          )}
          <p className="st__note">אי אפשר לבטל מתן כרטיסים. כל מתן נרשם ביומן עם השם שלכם, והמשתתף רואה על מה קיבל.</p>
        </>
      )}
      {who && v && <GiveSheet who={who} max={Math.min(v.perGrant, v.perStudentDay - who.mineToday, v.leftToday)} onClose={() => setWho(null)}
        send={(n, why, req) => x.staffGrant(campaignId, { runId, profileId: who.profileId, tickets: n, reason: why, requestId: req })}
        onDone={(r) => { toast(r.alreadyGranted ? 'הכרטיסים כבר נרשמו' : `${who.name} קיבל/ה ${word(r.tickets)}`, 'ok'); setWho(null); load() }} />}
    </section>
  )
}

function GiveSheet({ who, max, onClose, send, onDone }: { who: { name: string }; max: number; onClose: () => void; send: (n: number, why: string, req: string) => Promise<{ tickets: number; leftToday: number; alreadyGranted: boolean }>; onDone: (r: { tickets: number; alreadyGranted: boolean }) => void }) {
  const [n, setN] = useState(Math.min(1, max))
  const [why, setWhy] = useState(REASONS[0])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  // one request id per opened sheet: a retry after an unknown answer is the SAME grant
  const req = useRef(newId())
  const badWhy = why.trim().length < 2 || /[<>@]|\d{5,}/.test(why)
  return (
    <Modal open onClose={onClose} title={`כרטיסים ל${who.name}`} sub="כרטיסים נוספים להגרלה, על משהו טוב שקרה.">
      <form className="ui-stack" onSubmit={async (e) => {
        e.preventDefault(); if (badWhy || max < 1) return
        setBusy(true); setErr('')
        try { onDone(await send(n, why.trim(), req.current)) } catch (x) { setErr(errorText(x)) } finally { setBusy(false) }
      }}>
        <fieldset className="st__chips"><legend>כמה כרטיסים</legend>
          {[1, 2, 3, 4, 5].filter((k) => k <= max).map((k) => <label key={k} className={`st__chip${n === k ? ' is-on' : ''}`}><input type="radio" name="n" checked={n === k} onChange={() => setN(k)} /> <span className="num">{k}</span></label>)}
        </fieldset>
        <fieldset className="st__chips"><legend>על מה</legend>
          {REASONS.map((r) => <label key={r} className={`st__chip${why === r ? ' is-on' : ''}`}><input type="radio" name="why" checked={why === r} onChange={() => setWhy(r)} /> {r}</label>)}
        </fieldset>
        <label className="ui-field"><span className="ui-field__label">או במילים שלכם (המשתתף יראה את זה)</span><input className="ui-input" value={why} maxLength={120} onChange={(e) => setWhy(e.target.value)} aria-invalid={badWhy || undefined} /></label>
        <small className="st__note">בלי פרטים אישיים (טלפון, תעודת זהות, אימייל).</small>
        {err && <Banner tone="danger">{err}</Banner>}
        <Btn type="submit" size="lg" block busy={busy} disabled={badWhy || max < 1}><Ticket /> לתת {word(n)}</Btn>
      </form>
    </Modal>
  )
}
