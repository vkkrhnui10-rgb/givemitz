/**
 * ws-glue: ONE pending-boxes UI.
 *  - The personal area (worker E's MyArea) shows worker A's full boxes panel through E's slot 'pending-boxes' (registered here,
 *    on import), with "report" for a bonus task that a box unlocked.
 *  - The campaign page shows only a small teaser (how many boxes wait, bonus tasks unlocked) that opens the personal area, and
 *    nothing while the personal area is open, so the panel is never rendered twice.
 *  - Bonus tasks unlocked by a box are hidden from the public snapshot (R56), so the page's task list does not know them:
 *    useBoxBonusTasks returns them (from the participant's own boxes read, server-gated) as tasks the report flow can use.
 */
import { useEffect, useMemo, useState } from 'react'
import { Gift, KeyRound } from 'lucide-react'
import type { Campaign, Task } from '../../domain/app'
import { boxesFor, type UnlockedMission } from '../../api/boxes'
import { MyBoxesSlot } from '../boxes'
import { registerParticipantSlot, type SlotProps } from '../participant/slots'
import { onBoxesChanged } from './boxEvents'
import './glue.css'
export { notifyBoxesChanged } from './boxEvents'

function useBoxesChanged(): number {
  const [n, setN] = useState(0)
  useEffect(() => onBoxesChanged(() => setN((x) => x + 1)), [])
  return n
}

function PendingBoxesSlot({ campaign, profileId, points, onMission }: SlotProps) {
  return <MyBoxesSlot c={campaign} profileId={profileId} points={points} onMission={onMission} />
}
registerParticipantSlot('pending-boxes', PendingBoxesSlot)

interface Mine { sealed: number; missions: UnlockedMission[] }
function useMine(c: Campaign, profileId: string | undefined, points?: number): Mine | null {
  const api = boxesFor(c)
  const changed = useBoxesChanged()
  const [m, setM] = useState<Mine | null>(null)
  useEffect(() => {
    if (!api || !profileId) { setM(null); return }
    let live = true
    api.mine(c.id, profileId).then((d) => live && setM({ sealed: d.boxes.filter((b) => b.state === 'sealed').length, missions: d.missions }), () => live && setM(null))
    return () => { live = false }
  }, [api, c.id, profileId, points, changed])
  return m
}

/** One read per page: how many boxes wait, and the bonus tasks this participant unlocked through a box that the page's
 *  (public) task list does not carry. null = no boxes for this campaign/profile (or not connected). */
export interface ParticipantBoxes { sealed: number; bonus: Task[] }
export function useParticipantBoxes(c: Campaign, profileId: string | undefined, points?: number): ParticipantBoxes | null {
  const m = useMine(c, profileId, points)
  return useMemo(() => m && {
    sealed: m.sealed,
    bonus: m.missions.filter((x) => !c.tasks.some((t) => t.id === x.id)).map((x): Task => ({
      id: x.id, kind: 'custom', title: x.title, description: x.description || undefined, points: x.points, repeat: 'once', approval: 'manual', active: true, special: true,
    })),
  }, [m, c.tasks])
}

/** Campaign page teaser: opens the personal area, where the boxes panel lives. Renders nothing while that area is open. */
export function BoxesTeaser({ data, demo, hidden, onOpen, onBonus }: { data: ParticipantBoxes | null; demo?: boolean; hidden?: boolean; onOpen: () => void; onBonus?: (taskId: string) => void }) {
  if (hidden || !data || (!data.sealed && !data.bonus.length)) return null
  return (
    <section className="gl-tz" aria-label="קופסאות הפתעה">
      {data.sealed > 0 && (
        <div className="gl-tz__row">
          <span className="gl-tz__ico" aria-hidden="true"><Gift size={20} /></span>
          <span className="gl-tz__t">{data.sealed === 1 ? 'קופסת הפתעה מחכה לך' : <><b className="num">{data.sealed}</b> קופסאות הפתעה מחכות לך</>}{demo && <small> · הדגמה</small>}</span>
          <button type="button" className="ui-btn ui-btn--sm gl-tz__btn" onClick={onOpen}>לפתיחה</button>
        </div>
      )}
      {data.bonus.map((t) => (
        <div key={t.id} className="gl-tz__row">
          <span className="gl-tz__ico" aria-hidden="true"><KeyRound size={18} /></span>
          <span className="gl-tz__t">משימת בונוס רק לך: <b>{t.title}</b>{t.points ? <small> · <span className="num">{t.points}</span> נק׳</small> : null}</span>
          {onBonus && <button type="button" className="ui-btn ui-btn--sm gl-tz__btn" onClick={() => onBonus(t.id)} aria-label={`דיווח על משימת הבונוס ${t.title}`}>לדיווח</button>}
        </div>
      ))}
    </section>
  )
}
