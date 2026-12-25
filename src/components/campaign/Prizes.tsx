/** The prizes block of the campaign page. Own file (P6): FeaturePeek in the dashboard shows it without loading the whole
 * campaign page chunk. The styles stay in campaign-page.css (imported here too, so the previews look the same). */
import { Gift, Medal, PartyPopper, Trophy } from 'lucide-react'
import '../../pages/campaign/campaign-page.css'

const PRIZE_ICONS = [Trophy, Medal, Gift, PartyPopper]
export function Prizes({ prizes, over }: { prizes: { title: string; desc: string }[]; /** the campaign ended */ over?: boolean }) {
  return (
    <section className="pz" aria-labelledby="pz-t">
      <h2 id="pz-t"><Gift /> {over ? 'הפרסים' : 'על מה מתחרים?'}</h2>
      <div className="pz__grid">
        {prizes.map((p, i) => {
          const I = PRIZE_ICONS[i % PRIZE_ICONS.length]
          return <div key={i} className="pz__card" style={{ ['--i' as string]: i }}><span className="pz__ico"><I /></span><b>{p.title}</b><p>{p.desc}</p></div>
        })}
      </div>
    </section>
  )
}
