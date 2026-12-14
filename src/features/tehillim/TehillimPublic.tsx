/** Public campaign page: read a real psalm chapter, press "קראתי", track the whole book and how many books were finished. Demo only until the server exists. */
import { useState } from 'react'
import type { Campaign } from '../../domain/app'
import { CHAPTERS, FIVE, booksDone, gem, inProgress, nextChapter, useTehillim } from './store'
import './tehillim.css'

export function TehillimPublicCard({ c }: { c: Campaign }) {
  const [st, setSt] = useTehillim(c.id)
  const [pick, setPick] = useState<number | null>(null)
  const [msg, setMsg] = useState('')
  if (!c.demo || !st.on) return null
  const cur = pick ?? nextChapter(st.reads)
  const d = booksDone(st.reads), prog = inProgress(st.reads)
  const read = () => {
    const reads = [...st.reads]; reads[cur - 1] += 1
    const before = booksDone(st.reads), after = booksDone(reads)
    setSt({ ...st, reads, mine: st.mine + 1 })
    setPick(null)
    setMsg(after > before ? 'מזל טוב! סיימנו עוד ספר תהילים שלם!' : `תודה! פרק ${gem(cur)} נקרא.`)
  }
  return (
    <section className="cp__card th" aria-labelledby="cp-th">
      <div className="cp__cardh"><h2 id="cp-th">📖 מבצע תהילים</h2></div>
      <div className="th__meta"><span>ספרים שהושלמו: <b>{d}</b></span><span>בספר הנוכחי: <b>{prog}/150</b></span>{st.mine > 0 && <span>קראת: <b>{st.mine}</b></span>}</div>
      <div className="th__bar" role="progressbar" aria-valuemin={0} aria-valuemax={150} aria-valuenow={prog} aria-label="התקדמות בספר"><i style={{ width: `${(prog / 150) * 100}%` }} /></div>
      <label>פרק לקריאה: <select value={cur} onChange={(e) => setPick(Number(e.target.value))}>{CHAPTERS.map((_, i) => <option key={i} value={i + 1}>פרק {gem(i + 1)}{st.reads[i] > d ? ' ✓' : ''}</option>)}</select></label>
      <h3>תהילים פרק {gem(cur)}</h3>
      <p className="th__text" dir="rtl" lang="he">{CHAPTERS[cur - 1].map((v, i) => <span key={i}><span className="th__v">{gem(i + 1)}</span>{v} </span>)}</p>
      <div className="th__acts"><button type="button" className="ui-btn ui-btn--primary" onClick={read}>קראתי ✓</button></div>
      {msg && <div className="th__done" role="status">{msg}</div>}
      <div className="th__books" aria-label="התקדמות לפי ספרים">{FIVE.map(([a, b, n]) => { const done = st.reads.slice(a - 1, b).filter((x) => x > d).length, tot = b - a + 1; return <div className="th__book" key={n}><span>{n}</span><div className="th__bar"><i style={{ width: `${(done / tot) * 100}%` }} /></div><span>{done}/{tot}</span></div> })}</div>
    </section>
  )
}
