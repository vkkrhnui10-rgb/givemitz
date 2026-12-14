/** Public campaign page: the daily raffle, who is in it today, and the last winner. Demo only until the server draw exists. */
import type { Campaign } from '../../domain/app'
import { useRaffleStore } from './raffleStore'
import './raffle.css'

export function RafflePublicCard({ c, feed, me, peek }: { c: Campaign; feed: { id: string; name: string }[]; me?: string; peek?: boolean }) {
  const [st] = useRaffleStore(c.id)
  if (!c.demo || (!st.on && !peek)) return null
  const today = feed.filter((t) => !st.used.includes(t.id))
  const by = new Map<string, number>()
  today.forEach((t) => by.set(t.name, (by.get(t.name) ?? 0) + 1))
  const last = st.hist.find((h) => h.kind === 'daily')
  return (
    <section className="cp__card rfp" aria-labelledby="cp-raffle">
      <div className="cp__cardh"><h2 id="cp-raffle">🎡 הגרלה יומית</h2></div>
      <p>כל דיווח מאושר הוא כרטיס. מי שדיווח היום נכנס להגרלה. {last ? <>הזוכה האחרון: <b className="rfp__win">{last.winner}</b>.</> : 'עוד לא הוגרל.'}</p>
      {me && <p className="rfp__mine">{by.get(me) ? <>🎟️ יש לך היום <b className="num">{by.get(me)}</b> {by.get(me) === 1 ? 'כרטיס' : 'כרטיסים'}, סיכוי של <b className="num">{Math.round(((by.get(me) ?? 0) / today.length) * 100)}%</b>. כל דיווח מאושר מוסיף כרטיס.</> : <>🎟️ עוד אין לך כרטיס להיום. דיווח אחד מאושר, ואת/ה בהגרלה!</>}</p>}
      {by.size > 0 ? (
        <ul className="rfp__ppl" aria-label="מי בהגרלה היום">{[...by].map(([n, k]) => <li key={n}>{n}{k > 1 ? ` · ${k} כרטיסים` : ''}{me && n === me ? ' (את/ה)' : ''}</li>)}</ul>
      ) : <p>עוד אין כרטיסים להיום. מדווחים ונכנסים להגרלה!</p>}
    </section>
  )
}
