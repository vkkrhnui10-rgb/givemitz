/** Public campaign page: read a psalm chapter on the site (a different free chapter each time, so the whole book gets completed), or read from a printed book and report which chapters, for the owner to approve. Demo only until the server exists. */
import { useState } from 'react'
import type { Campaign } from '../../domain/app'
import { CHAPTERS, FIVE, booksDone, freeChapters, gem, inProgress, markRead, pendingSet, useTehillim } from './store'
import './tehillim.css'
import { extrasFor } from '../../api/extras'
import { TehillimLiveCard } from './TehillimLive'

/** live campaign (server accepted): the server card; demo: the local one */
export function TehillimPublicCard({ c, me, peek, pid, onNeedProfile }: { c: Campaign; me?: string; peek?: boolean; pid?: string; onNeedProfile?: () => void }) {
  const x = extrasFor(c)
  return x ? <TehillimLiveCard c={c} x={x} pid={pid} onNeedProfile={onNeedProfile} /> : <TehillimDemoCard c={c} me={me} peek={peek} />
}

function TehillimDemoCard({ c, me, peek }: { c: Campaign; me?: string; peek?: boolean }) {
  const [st, setSt] = useTehillim(c.id)
  const [msg, setMsg] = useState('')
  const [pickBook, setPickBook] = useState<number[] | null>(null)
  const [name, setName] = useState(me ?? '')
  if (!c.demo || (!st.on && !peek)) return null
  const myClaim = st.claims.find((k) => k.mine)
  const d = booksDone(st.reads), prog = inProgress(st.reads), claimed = st.claims.length, free = freeChapters(st)
  const pend = pendingSet(st)
  const canSite = st.mode !== 'book', canBook = st.mode !== 'site'
  const take = () => {
    const pool = free.filter((x) => !pend.has(x)); const list = pool.length ? pool : free
    if (!list.length) { setMsg('כל הפרקים בספר הזה כבר נקראו או בקריאה. נחכה לספר הבא.'); return }
    const ch = list[Math.floor(Math.random() * list.length)]
    setSt({ ...st, claims: [...st.claims.filter((k) => !k.mine), { c: ch, name: me ?? 'את/ה', mine: true }] }); setMsg('')
  }
  const release = () => setSt({ ...st, claims: st.claims.filter((k) => !k.mine) })
  const done = () => {
    if (!myClaim) return
    const before = booksDone(st.reads); const next = markRead(st, [myClaim.c]); next.mine = st.mine + 1
    setSt(next); setMsg(booksDone(next.reads) > before ? 'מזל טוב! סיימנו עוד ספר תהילים שלם!' : `תודה! פרק ${gem(myClaim.c)} נקרא.`)
  }
  const sendBook = () => {
    if (!pickBook?.length || !name.trim()) return
    setSt({ ...st, claims: st.claims.filter((k) => !pickBook.includes(k.c)), pending: [...st.pending, { id: String(Date.now()), name: name.trim(), chapters: [...pickBook].sort((a, b) => a - b), at: Date.now() }] })
    setPickBook(null); setMsg('נשלח לאישור. הפרקים יספרו אחרי שהמנהל יאשר.')
  }
  return (
    <section className="cp__card th" aria-labelledby="cp-th">
      <div className="cp__cardh"><h2 id="cp-th">📖 מבצע תהילים</h2></div>
      <p>משלימים ביחד ספר תהילים שלם. כל פעם מקבלים פרק אחר, כדי שלא יקראו אותו פרק פעמיים.</p>
      <div className="th__stat" aria-label={`ספר נוכחי: ${d + 1}`}>
        <div className="th__s th__s--done"><b>{prog}</b> פרקים נקראו</div>
        <div className="th__s th__s--now"><b>{claimed}</b> פרקים בקריאה</div>
        <div className="th__s th__s--free"><b>{Math.max(0, 150 - prog - claimed)}</b> פרקים פנויים</div>
      </div>
      <div className="th__meta"><span>ספרים שהושלמו: <b>{d}</b></span>{st.mine > 0 && <span>קראת באתר: <b>{st.mine}</b></span>}</div>
      <div className="th__bar" role="progressbar" aria-valuemin={0} aria-valuemax={150} aria-valuenow={prog} aria-label="התקדמות בספר"><i style={{ width: `${(prog / 150) * 100}%` }} /></div>
      {canSite && !myClaim && <div className="th__acts"><button type="button" className="ui-btn ui-btn--primary" onClick={take}>📖 קבל פרק לקריאה באתר</button></div>}
      {canSite && myClaim && (
        <>
          <h3>תהילים פרק {gem(myClaim.c)}</h3>
          <p className="th__text" dir="rtl" lang="he">{CHAPTERS[myClaim.c - 1].map((v, i) => <span key={i}><span className="th__v">{gem(i + 1)}</span>{v} </span>)}</p>
          <div className="th__acts"><button type="button" className="ui-btn ui-btn--primary" onClick={done}>קראתי ✓</button><button type="button" className="ui-btn ui-btn--ghost" onClick={release}>פרק אחר</button></div>
        </>
      )}
      {canBook && (
        <details className="th__book-form" open={!!pickBook} onToggle={(e) => { if ((e.target as HTMLDetailsElement).open && !pickBook) setPickBook([]) ; else if (!(e.target as HTMLDetailsElement).open) setPickBook(null) }}>
          <summary>קראתי מתוך ספר תהילים (בלי טלפון)</summary>
          <p className="th__muted">קראתם בספר? סמנו אילו פרקים, והמנהל יאשר.</p>
          <label>שם: <input value={name} onChange={(e) => setName(e.target.value)} placeholder="השם שלכם" /></label>
          <div className="th__chips" role="group" aria-label="פרקים פנויים">
            {free.map((n) => { const on = !!pickBook?.includes(n); return <button type="button" key={n} aria-pressed={on} className={`th__chip${on ? ' is-on' : ''}`} onClick={() => setPickBook((p) => (p ?? []).includes(n) ? (p ?? []).filter((x) => x !== n) : [...(p ?? []), n])}>{gem(n)}</button> })}
          </div>
          <div className="th__acts"><button type="button" className="ui-btn ui-btn--primary" disabled={!pickBook?.length || !name.trim()} onClick={sendBook}>שליחה לאישור ({pickBook?.length ?? 0})</button></div>
        </details>
      )}
      {msg && <div className="th__done" role="status">{msg}</div>}
      <div className="th__books" aria-label="התקדמות לפי ספרים">{FIVE.map(([a, b, n]) => { const dn = st.reads.slice(a - 1, b).filter((x) => x > d).length, tot = b - a + 1; return <div className="th__book" key={n}><span>{n}</span><div className="th__bar"><i style={{ width: `${(dn / tot) * 100}%` }} /></div><span>{dn}/{tot}</span></div> })}</div>
    </section>
  )
}
