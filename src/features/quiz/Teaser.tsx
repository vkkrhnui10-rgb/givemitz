/** Campaign page: the quiz running now (big join button) and the next scheduled ones with a countdown. No questions here. */
import { useEffect, useState } from 'react'
import { quizFor, type QuizTeaser } from '../../api/quiz'
import type { Campaign } from '../../domain/app'
import { link } from '../../lib/router'
import './teaser.css'

export function QuizTeaserCard({ c }: { c: Campaign }) {
  const qa = quizFor(c)
  const [items, setItems] = useState<QuizTeaser[]>([])
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    if (!qa) return
    let live = true
    const load = () => qa.teasers(c.id).then((x) => live && setItems(x), () => {})
    load()
    const t = setInterval(() => { if (!document.hidden) load() }, 60_000)
    return () => { live = false; clearInterval(t) }
  }, [qa, c.id])
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [])
  if (!items.length) return null
  return (
    <section className="qtz" aria-label="חידונים חיים">
      {items.map((q) => {
        const until = q.scheduledAt ? Date.parse(q.scheduledAt) - now : 0
        return (
          <article key={q.quizId} className={`qtz__card${q.live ? ' is-live' : ''}`}>
            <span className="qtz__emoji" aria-hidden="true">{q.coverEmoji}</span>
            <div className="qtz__body">
              <small>{q.live ? '🔴 חידון חי עכשיו' : 'חידון חי בקרוב'}</small>
              <h3>{q.title}</h3>
              {q.live ? <p><span className="num">{q.live.players}</span> כבר בחדר</p> : q.scheduledAt && <p>{new Date(q.scheduledAt).toLocaleString('he-IL', { weekday: 'long', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' })}{until > 0 && until < 86400_000 ? <> · עוד <b className="num">{fmt(until)}</b></> : ''}</p>}
            </div>
            {q.live && <a className="qtz__join" href={link.quiz(q.live.code)}>הצטרפות 🎮</a>}
          </article>
        )
      })}
    </section>
  )
}
const fmt = (ms: number) => { const s = Math.floor(ms / 1000), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return h ? `${h}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}` : `${m}:${String(x).padStart(2, '0')}` }
