/**
 * Owner card: the daily raffle and the final raffle, with the wheel. A ticket is one approved report; "draw" picks one
 * ticket at random, and then the owner chooses: reset today's tickets, or keep them for the final raffle.
 * DEMO ONLY here (the tickets come from the labelled demo activity, nothing is stored on a server). The real, server-side
 * draw is the candidate in backend/unified/supabase/candidates/r73_raffle_tickets_candidate.sql and needs an explicit "כן".
 */
import { count } from '../../lib/count'
import { useEffect, useRef, useState } from 'react'
import { useReportAddon } from '../addons/report'
import { api } from '../../api'
import type { Campaign } from '../../domain/app'
import { Clock3, Dices, Ticket as TicketIcon, Trophy, Video } from 'lucide-react'
import { Badge, Btn, DemoBadge, Toggle } from '../../components/ui/kit'
import './raffle.css'
import '../boxes/catch.css' // the live draw opens in the same window as the catch
import { expandFeed, grantTickets, pickIdx, useRaffleStore, type Store, type Ticket } from './raffleStore'
import { extrasFor } from '../../api/extras'
import { TicketsLiveOwner } from './TicketsLive'
import { PeekButton } from '../peek/FeaturePeek'

/** Optional proof video: the owner shares this tab, we record the draw and offer the file when it ends. Nothing is uploaded. */
async function startRecording(): Promise<(() => void) | null> {
  try {
    if (!navigator.mediaDevices?.getDisplayMedia || typeof MediaRecorder === 'undefined') return null
    const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 20 }, audio: false })
    const rec = new MediaRecorder(stream, { videoBitsPerSecond: 1_500_000 }); const parts: Blob[] = []
    rec.ondataavailable = (e) => { if (e.data.size) parts.push(e.data) }
    rec.onstop = () => { stream.getTracks().forEach((t) => t.stop()); const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(parts, { type: 'video/webm' })); a.download = `givemitz-raffle-${Date.now()}.webm`; a.click() }
    rec.start()
    return () => { if (rec.state !== 'inactive') rec.stop() }
  } catch { return null }
}

/** Demo: the manager gives tickets by hand (on a real campaign this is the server's R78 form). Counts in the final draw only. */
function DemoGrant({ names, onGive }: { names: string[]; onGive: (g: { name: string; n: number; reason: string }) => void }) {
  const [who, setWho] = useState(''); const [n, setN] = useState(5); const [why, setWhy] = useState('')
  if (!names.length) return null
  return (
    <fieldset className="rf__give"><legend>לתת כרטיסים</legend>
      <label className="ui-field"><span className="ui-field__label">למי</span><select className="ui-input ui-select" value={who} onChange={(e) => setWho(e.target.value)}><option value="">בחרו משתתף</option>{names.map((x) => <option key={x}>{x}</option>)}</select></label>
      <label className="ui-field"><span className="ui-field__label">כמה כרטיסים (1 עד 100)</span><input className="ui-input num" type="number" min={1} max={100} value={n} onChange={(e) => setN(Math.max(1, Math.min(100, Math.round(Number(e.target.value) || 1))))} /></label>
      <label className="ui-field"><span className="ui-field__label">על מה</span><input className="ui-input" maxLength={120} value={why} onChange={(e) => setWhy(e.target.value)} placeholder="למשל: עזרה בארגון האירוע" /></label>
      <Btn size="sm" disabled={!who || !why.trim()} onClick={() => { onGive({ name: who, n, reason: why.trim() }); setWhy('') }}>מתן כרטיסים</Btn>
    </fieldset>
  )
}

export function RaffleFeatureCard({ c }: { c: Campaign }) {
  const [feed, setFeed] = useState<Ticket[]>([])
  const [st, setStore] = useRaffleStore(c.id)
  useReportAddon(c.demo ? { key: 'raffle', on: st.on, status: st.on ? 'הגרלה יומית פעילה בדף הקמפיין' : undefined } : null)
  const [spin, setSpin] = useState<{ shown: string; done: boolean; winner?: Ticket; kind: 'daily' | 'final' } | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const [wantRec, setWantRec] = useState(false)
  const stopRec = useRef<(() => void) | null>(null)
  useEffect(() => { let live = true; api.snapshot(c.id).then((s) => { if (live) setFeed(expandFeed(s.feed)) }, () => {}); return () => { live = false; clearTimeout(timer.current) } }, [c.id])
  const x = extrasFor(c)
  if (x) return <TicketsLiveOwner c={c} x={x} />
  if (!c.demo) {
    return (
      <section aria-labelledby="ft-raffle"><h2 id="ft-raffle" className="ft__h">הגרלות</h2>
        <article className="ui-card ft is-locked" style={{ ['--c' as string]: 'var(--sun)' }}><div className="ft__top"><span className="ft__ico" aria-hidden="true"><TicketIcon /></span><Badge><Clock3 size={12} /> בקרוב</Badge></div>
          <h3>הגרלה יומית והגרלה סופית</h3>
          <p>כל דיווח מאושר הוא כרטיס. בסוף היום מגרילים כרטיס אחד, ובוחרים אם לאפס את כרטיסי היום או לשמור אותם להגרלה הסופית. התוצאה נשמרת ואי אפשר לשנות אותה.</p>
</article>
      </section>
    )
  }
  const today = feed.filter((t) => !st.used.includes(t.id))
  const run = async (kind: 'daily' | 'final') => {
    if (wantRec) stopRec.current = await startRecording()
    const pool = kind === 'final' ? [...st.banked, ...today, ...grantTickets(st.grants)] : today
    if (!pool.length) return
    const w = pool[pickIdx(pool.length)]
    const names = pool.map((p) => p.name)
    let i = 0, delay = 60
    setSpin({ shown: names[0], done: false, kind })
    const tick = () => {
      i++
      if (delay > 420) { setSpin({ shown: w.name, done: true, winner: w, kind }); return }
      setSpin({ shown: names[pickIdx(names.length)], done: false, kind })
      delay *= 1.16; timer.current = setTimeout(tick, delay)
    }
    timer.current = setTimeout(tick, delay)
  }
  const finish = (mode: 'reset' | 'keep') => {
    if (!spin?.winner) return
    const kind = spin.kind
    let next: Store
    if (kind === 'final') next = { on: st.on, used: [...st.used, ...today.map((t) => t.id)], banked: [], grants: [], hist: [{ at: Date.now(), kind, winner: spin.winner.name, pool: st.banked.length + today.length + grantTickets(st.grants).length }, ...st.hist] }
    else next = {
      on: st.on,
      grants: st.grants,
      used: [...st.used, ...today.map((t) => t.id)],
      banked: mode === 'keep' ? [...st.banked, ...today] : st.banked,
      hist: [{ at: Date.now(), kind, winner: spin.winner.name, pool: today.length }, ...st.hist],
    }
    setStore(next); setSpin(null); stopRec.current?.(); stopRec.current = null
  }
  return (
    <section aria-labelledby="ft-raffle">
      <h2 id="ft-raffle" className="ft__h">הגרלות</h2>
      <article className={`ui-card ft rf${st.on ? ' is-on' : ''}`} style={{ ['--c' as string]: 'var(--sun)' }}>
        <div className="ft__top"><span className="ft__ico" aria-hidden="true"><TicketIcon /></span><span className="ft__topr"><DemoBadge /><Toggle checked={st.on} label="הגרלה יומית פעילה בעמוד הקמפיין" onChange={(v) => setStore({ ...st, on: v })} /></span></div>
        <h3>הגרלה יומית והגרלה סופית</h3>
        <p>כל דיווח מאושר הוא כרטיס. לוחצים "עשיית הגרלה", הגלגל מסתובב ומוצא זוכה. אחר כך בוחרים: לאפס את כרטיסי היום, או לשמור אותם להגרלה הסופית.</p>
        <p className="ft__note">כשההגרלה פעילה, היא מופיעה בעמוד הקמפיין עם המשתתפים והכרטיסים.</p>
        <PeekButton id="raffle" c={c} />
        <div className="ft__row"><Toggle checked={wantRec} label="להקליט את ההגרלה" onChange={setWantRec} /><span><Video size={15} aria-hidden="true" /> להקליט את ההגרלה (וידאו לשליחה, לא חובה). הדפדפן ישאל איזה חלון לשתף, והקובץ יורד אליכם.</span></div>
        <div className="rf__nums"><span><b>{count(today.length, 'כרטיס אחד', 'כרטיסים')}</b> היום</span><span><b className="num">{st.banked.length}</b> שמורים לסוף</span></div>
        <div className="rf__btns">
          <Btn size="sm" onClick={() => run('daily')} disabled={!today.length || !!spin}><Dices /> עשיית הגרלה</Btn>
          <Btn size="sm" variant="ghost" onClick={() => run('final')} disabled={(!st.banked.length && !today.length && !st.grants.length) || !!spin}><Trophy /> הגרלה סופית</Btn>
        </div>
        <details className="rf__tix" open><summary>כל הכרטיסים ({today.length + st.banked.length + grantTickets(st.grants).length})</summary>
          {(() => {
            const m = new Map<string, { t: number; b: number; g: number }>()
            const add = (name: string, k: 't' | 'b' | 'g', n = 1) => m.set(name, { ...(m.get(name) ?? { t: 0, b: 0, g: 0 }), [k]: (m.get(name)?.[k] ?? 0) + n })
            today.forEach((x) => add(x.name, 't')); st.banked.forEach((x) => add(x.name, 'b')); st.grants.forEach((g) => add(g.name, 'g', g.n))
            const sum = (v: { t: number; b: number; g: number }) => v.t + v.b + v.g
            const rows = [...m].sort((a, b) => sum(b[1]) - sum(a[1])); const tot = rows.reduce((q, r) => q + sum(r[1]), 0) || 1
            return rows.length ? <div className="rf__scroll" role="region" tabIndex={0} aria-label="טבלת הכרטיסים"><table className="rf__tbl"><thead><tr><th>שם</th><th>היום</th><th>שמורים</th><th>מהמנהל</th><th>סיכוי בסופית</th></tr></thead><tbody>{rows.map(([n, v]) => <tr key={n}><td>{n}</td><td className="num">{v.t}</td><td className="num">{v.b}</td><td className="num">{v.g}</td><td className="num">{Math.round((sum(v) / tot) * 100)}%</td></tr>)}</tbody></table></div> : <p>עוד אין כרטיסים.</p>
          })()}
        </details>
        <DemoGrant names={[...new Set(feed.map((f) => f.name))]} onGive={(g) => setStore({ ...st, grants: [{ ...g, id: Math.random().toString(36).slice(2, 10) }, ...st.grants].slice(0, 50) })} />
        <p className="ft__note">בהדגמה הכרטיסים מגיעים מהפעילות לדוגמה. אף אחד לא מקבל פרס.</p>
        {st.hist.length > 0 && <ul className="rf__hist">{st.hist.slice(0, 5).map((h) => <li key={h.at}>{h.kind === 'final' ? 'סופית' : 'יומית'}: <b>{h.winner}</b> <small>מתוך {count(h.pool, 'כרטיס אחד', 'כרטיסים')}</small></li>)}</ul>}
      </article>
      {spin && (
        <div className="cg-modal" role="dialog" aria-modal="true" aria-label="הגרלה">
          <div className="cg-modal__box rf__box">
            <h3>{spin.kind === 'final' ? '🏆 ההגרלה הסופית' : '🎡 ההגרלה היומית'}</h3>
            <div className={`rf__wheel${spin.done ? ' is-done' : ''}`} aria-live="polite"><span>{spin.done ? '🎉' : '🎡'}</span><b>{spin.shown}</b>{spin.done && <small>הזוכה!</small>}</div>
            {spin.done && (spin.kind === 'daily'
              ? <div className="rf__after"><p>מה עושים עם כרטיסי היום?</p><div className="cg-modal__actions"><Btn variant="ghost" onClick={() => finish('reset')}>לאפס אותם</Btn><Btn onClick={() => finish('keep')}>לשמור להגרלה הסופית</Btn></div></div>
              : <div className="cg-modal__actions"><Btn onClick={() => finish('reset')}>סגירה</Btn></div>)}
          </div>
        </div>
      )}
    </section>
  )
}
