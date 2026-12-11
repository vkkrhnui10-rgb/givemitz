/**
 * ws-participant: extension slots in the personal area. Another workstream registers a component for a slot (for example
 * worker A's pending boxes: registerParticipantSlot('pending-boxes', MyBoxes)). An empty slot renders nothing, so no
 * placeholder content is ever shown as real.
 */
import type { ComponentType } from 'react'
import type { Campaign } from '../../domain/app'

export type SlotName = 'pending-boxes' | /* ws-shop: reward-shop orders waiting for hand-over */ 'pending-prizes'
export interface SlotProps { campaign: Campaign; profileId: string; /** ws-glue: approved points (refresh hint) and "report this task" */ points?: number; onMission?: (taskId: string) => void }
const slots = new Map<SlotName, ComponentType<SlotProps>>()
export function registerParticipantSlot(name: SlotName, C: ComponentType<SlotProps>) { slots.set(name, C) }
export function ParticipantSlot({ name, ...p }: SlotProps & { name: SlotName }) {
  const C = slots.get(name)
  return C ? <C {...p} /> : null
}
