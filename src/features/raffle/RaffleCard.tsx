/**
 * Owner card: the daily raffle and the final raffle, with the wheel. A ticket is one approved report; "draw" picks one
 * ticket at random, and then the owner chooses: reset today's tickets, or keep them for the final raffle.
 * DEMO ONLY here (the tickets come from the labelled demo activity, nothing is stored on a server). The real, server-side
 * draw is the candidate in backend/unified/supabase/candidates/r73_raffle_tickets_candidate.sql and needs an explicit "כן".
 */
import { useEffect, useRef, useState } from 'react'
import { api } from '../../api'
import type { Campaign } from '../../domain/app'
import { Btn, DemoBadge } from '../../components/ui/kit'
import './raffle.css'
import { pickIdx, useRaffleStore, type Store, type Ticket } from './raffleStore'

export function RaffleFeatureCard({ c }: { c: Campaign }) {
  const [feed, setFeed] = useState<Ticket[]>([])
  const [st, setStore] = useRaffleStore(c.id)
  const [spin, setSpin] = useState<{ shown: string; done: boolean; winner?: Ticket; kind: 'daily' | 'final' } | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => { let live = true; api.snapshot(c.id).then((s) => { if (live) setFeed(s.feed.map((f) => ({ id: f.id, name: f.name }))) }, () => {}); return () => { live = false; clearTimeout(timer.current) } }, [c.id])
  if (!c.demo) {
    return (
      <section aria-labelledby="ft-raffle"><h2 id="ft-raffle" className="ft__h">הגרלות וגלגל מזל</h2>
        <article className="ui-card ft"><div className="ft__top"><span className="ft__ico" aria-hidden="true">🎡</span></div>
          <h3>הגרלה יומית והגרלה סופית</h3>
          <p>כל דיווח מאושר הוא כרטיס. בסוף היום מגרילים כרטיס אחד, ובוחרים אם לאפס את כרטיסי היום או לשמור אותם להגרלה הסופית. ההגרלה נעשית בשרת ונשמרת.</p>
          <p className="ft__note">יופיע כאן אחרי שהשרת יעודכן (R73) ואישרתם את ההפעלה.</p></article>
      </section>
    )
  }
  const today = feed.filter((t) => !st.used.includes(t.id))
  const run = (kind: 'daily' | 'final') => {
    const pool = kind === 'final' ? [...st.banked, ...today] : today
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
    if (kind === 'final') next = { on: st.on, used: [...st.used, ...today.map((t) => t.id)], banked: [], hist: [{ at: Date.now(), kind, winner: spin.winner.name, pool: st.banked.length + today.length }, ...st.hist] }
    else next = {
      on: st.on,
      used: [...st.used, ...today.map((t) => t.id)],
      banked: mode === 'keep' ? [...st.banked, ...today] : st.banked,
      hist: [{ at: Date.now(), kind, winner: spin.winner.name, pool: today.length }, ...st.hist],
    }
    setStore(next); setSpin(null)
  }
  return (
    <section aria-labelledby="ft-raffle">
      <h2 id="ft-raffle" className="ft__h">הגרלות וגלגל מזל</h2>
      <article className="ui-card ft rf">
        <div className="ft__top"><span className="ft__ico" aria-hidden="true">🎡</span><DemoBadge /></div>
        <h3>הגרלה יומית והגרלה סופית</h3>
        <p>כל דיווח מאושר הוא כרטיס. לוחצים "עשיית הגרלה", הגלגל מסתובב ומוצא זוכה. אחר כך בוחרים: לאפס את כרטיסי היום, או לשמור אותם להגרלה הסופית.</p>
        <label className="rf__on"><input type="checkbox" checked={st.on} onChange={(e) => setStore({ ...st, on: e.target.checked })} /> הגרלה יומית פעילה: מופיעה בעמוד הקמפיין עם המשתתפים והכרטיסים</label>
        <div className="rf__nums"><span><b className="num">{today.length}</b> כרטיסים היום</span><span><b className="num">{st.banked.length}</b> שמורים לסוף</span></div>
        <div className="rf__btns">
          <Btn size="sm" onClick={() => run('daily')} disabled={!today.length || !!spin}>🎡 עשיית הגרלה</Btn>
          <Btn size="sm" variant="ghost" onClick={() => run('final')} disabled={(!st.banked.length && !today.length) || !!spin}>🏆 הגרלה סופית</Btn>
        </div>
        <p className="ft__note">בהדגמה הכרטיסים מגיעים מהפעילות לדוגמה. אף אחד לא מקבל פרס ושום דבר לא נשלח לשרת.</p>
        {st.hist.length > 0 && <ul className="rf__hist">{st.hist.slice(0, 5).map((h) => <li key={h.at}>{h.kind === 'final' ? '🏆 סופית' : '🎡 יומית'}: <b>{h.winner}</b> <small>מתוך {h.pool} כרטיסים</small></li>)}</ul>}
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
