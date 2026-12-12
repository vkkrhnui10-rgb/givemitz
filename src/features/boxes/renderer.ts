/**
 * Which box renderer draws a box. 'gift' (ws-giftbox): the owner's gift-box images, layered and animated on his timing (the
 * default). 'hero' (ws-herobox): the owner's chest image. 'classic': the code-drawn designs (stage.ts).
 * The server's `design` value is kept as is (it names the box type); only the drawing changes.
 */
import type { BoxDesign, RevealItem } from '../../api/boxes'
import type { Tier } from './stage'

export type BoxRenderer = 'gift' | 'hero' | 'classic'
export const BOX_RENDERER = 'gift' as BoxRenderer
export const rendererFor = (_design: BoxDesign): BoxRenderer => BOX_RENDERER


/** What the opener, the owner preview and the shelf drive on a stage (both renderers implement it). */
export interface BoxStage {
  hint: boolean
  rumble: boolean
  sum: { r: RevealItem; at: number }[]
  wobv: number
  sqv: number
  enter(): void
  tap(level: number): void
  upgrade(tier: Tier): void
  windup(): void
  burst(tier?: Tier): void
  reveal(r: RevealItem): void
  completeCard(): void
  summary(items: RevealItem[], instant?: boolean): void
  settle(): void
  reset(): void
  frame(time: number, dt?: number): void
  resize(): void
  setSlot(s: { x: number; y: number; w: number; h: number } | null): void
  /** Resolves when the stage's images are ready (hero); the host draws a frame then (still frames, reduced motion). */
  ready?: Promise<void>
}
