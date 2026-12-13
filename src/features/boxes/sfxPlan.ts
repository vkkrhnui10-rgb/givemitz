/**
 * Which sound plays for which moment of the opening (ws-boxsound). Pure data: the app (sound.ts) and the preview video tool
 * (scripts/boxes-render.mjs) both play exactly these cues. The sounds themselves are mastered files made by
 * scripts/boxes-sfx.py (one key, D major pentatonic; relative levels are baked in, so a cue's gain is a small adjustment).
 */
import { BOX_RENDERER } from './renderer'

export const SFX_NAMES = ['idle', 'tap', 'charge', 'release', 'burst', 'rise', 'reveal1', 'reveal2', 'reveal3', 'sparkle', 'summary', 'tick', 'sig-coins', 'sig-bells', 'sig-ice', 'sig-pop', 'gift-bounce', 'gift-ribbon', 'gift-pop'] as const
/** A box type's own touch at the burst (ws-boxtypes, variants.ts): coins, Hanukkah bells, ice, a party pop. */
export type SigName = Extract<SfxName, `sig-${string}`>
export type SfxName = (typeof SFX_NAMES)[number]
/** One sound: `at` seconds after the call, `gain` on top of the mastered level, `rate` = playback rate (pitch in the key). */
export interface Cue { name: SfxName; at: number; gain: number; rate?: number }

/** Reduced motion: quieter, and only the sounds that carry meaning (a tap, a reward, the end). */
export const CALM_SFX: ReadonlySet<SfxName> = new Set<SfxName>(['tap', 'gift-bounce', 'reveal1', 'reveal2', 'reveal3', 'summary'])
export const CALM_GAIN = 0.55
export const MASTER_GAIN = 0.9

// the three taps climb D -> E -> F# (whole steps inside the pentatonic scale)
const TAP_STEPS = [0, 2, 4]
const semis = (n: number) => Math.pow(2, n / 12)
// the count-up's ticks: D E F# A B D' (the pentatonic scale, one octave)
const TICK_STEPS = [0, 2, 4, 7, 9, 12]
/** The reveal sound by the size of the reward (display weight from stage.itemWeight; never chance, never the server's odds). */
export const revealSound = (weight: number): SfxName => (weight >= 3.2 ? 'reveal3' : weight >= 2.2 ? 'reveal2' : 'reveal1')

/** The gift box (ws-giftbox) has its own tap (a playful bounce), ribbon release and opening pop with a cheerful chime. */
const GIFT = BOX_RENDERER === 'gift'
/** The cues the active renderer never plays (the gift's own three replace the chest's tap, release, burst and rise). */
export const UNUSED_SFX: ReadonlySet<SfxName> = new Set<SfxName>(GIFT ? ['tap', 'release', 'burst', 'rise'] : ['gift-bounce', 'gift-ribbon', 'gift-pop'])

export const CUES = {
  idle: (): Cue[] => [{ name: 'idle', at: 0, gain: 1 }],
  knock: (step: number): Cue[] => [{ name: GIFT ? 'gift-bounce' : 'tap', at: 0, gain: 1, rate: semis(TAP_STEPS[Math.max(0, Math.min(2, step))]) }],
  /** the charge starts with the first knock and rises by itself (about 1.15 s) */
  riser: (level: number): Cue[] => (level === 1 ? [{ name: 'charge', at: 0, gain: 1 }] : []),
  upgrade: (): Cue[] => [{ name: 'sparkle', at: 0, gain: 0.8 }],
  release: (): Cue[] => [{ name: GIFT ? 'gift-ribbon' : 'release', at: 0, gain: 1 }],
  burst: (tier: number, sig: SigName | null = null): Cue[] => [
    { name: GIFT ? 'gift-pop' : 'burst', at: 0, gain: 1 },
    { name: 'sparkle', at: 0.12, gain: Math.min(1, 0.45 + 0.1 * tier) * (sig ? 0.6 : 1) },
    ...(sig ? [{ name: sig, at: 0.07, gain: 0.95 }] : []),
    ...(GIFT ? [] : [{ name: 'rise' as const, at: 0.42, gain: 0.85 }]),
  ],
  reveal: (i: number, weight: number, count: number): Cue[] => [{ name: revealSound(weight), at: 0, gain: i === count - 1 ? 1 : 0.88 }],
  /** a rare reward lands (gift v2): the biggest chime, bells over it and a sparkle tail (same key; never a chance cue) */
  rare: (): Cue[] => [
    { name: 'reveal3', at: 0, gain: 1 },
    { name: 'sig-bells', at: 0.06, gain: 0.8 },
    { name: 'gift-bounce', at: 0.02, gain: 0.5, rate: semis(5) },
    { name: 'sparkle', at: 0.22, gain: 0.75 },
  ],
  /** the count-up ticks climb the pentatonic scale as the number grows (k = 0..1 of the count) */
  tick: (k = 0): Cue[] => [{ name: 'tick', at: 0, gain: 0.85 + 0.15 * k, rate: semis(TICK_STEPS[Math.max(0, Math.min(TICK_STEPS.length - 1, Math.round(k * (TICK_STEPS.length - 1))))]) }],
  fanfare: (tier: number): Cue[] => [{ name: 'summary', at: 0, gain: 1 }, ...(tier >= 4 ? [{ name: 'sparkle' as const, at: 0.38, gain: 0.6 }] : [])],
}
