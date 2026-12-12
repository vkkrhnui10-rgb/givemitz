/**
 * A box type's own touch at the burst (ws-boxtypes), kept apart from the opening motion: which particles the type adds, how
 * they move and how they are drawn. The motion (hero.ts today, the owner's next opening animation later) only asks this
 * module, so the types' colours (variants.ts), recoloured chest (tint.ts), particles (here) and signature sounds (sfxPlan.ts)
 * carry over to any new motion unchanged.
 */
import { css, dark, lite, mix, type RGB } from './geo'
import { PAL } from './palette'
import type { HeroVariant } from './variants'

/** The particles only some types have. */
export type TypeKind = 'coin' | 'ember' | 'heart'
export const TYPE_KINDS: readonly TypeKind[] = ['coin', 'ember', 'heart']
export const isTypeKind = (k: string): k is TypeKind => (TYPE_KINDS as readonly string[]).includes(k)
/** gravity and drag per 60 fps frame (the motion's own particles have theirs) */
export const TYPE_GRAV: Record<TypeKind, number> = { coin: 0.2, ember: -0.03, heart: 0.05 }
export const TYPE_DRAG: Record<TypeKind, number> = { coin: 0.975, ember: 0.96, heart: 0.97 }
/** base size (in units of a 300 px box) and life in frames */
export const TYPE_SIZE: Record<TypeKind, number> = { coin: 7.5, ember: 3.6, heart: 7.5 }
export const typeLife = (k: TypeKind, rnd: number) => (k === 'ember' ? 60 + rnd * 50 : 70 + rnd * 70)

/** One burst of particles: how many (before the motion's own caps), which kind, and how they leave the box. */
export interface TypeEmit { n: number; kind: TypeKind | 'glint' | 'star' | 'confetti'; speed: number; up?: number; spread?: number; color?: string }

/** The type's own particles at the burst (on top of the motion's sparks, stars and confetti). `mult` scales with the tier. */
export function typeBurst(v: HeroVariant, mult: number): TypeEmit[] {
  const n = (k: number) => Math.round(k * mult)
  switch (v.extra) {
    case 'coin': return [{ n: n(22), kind: 'coin', speed: 9, up: 3, spread: 1.9, color: css(v.metal ?? PAL.sun) }]
    case 'ember': return [{ n: n(34), kind: 'ember', speed: 6, spread: 2.4, up: 1.5, color: css(mix(v.light, PAL.flame, 0.35)) }]
    case 'heart': return [{ n: n(14), kind: 'heart', speed: 6.5, up: 1.5, spread: 2.2, color: css(lite(v.glow2, 0.25)) }]
    case 'ice': return [{ n: n(18), kind: 'glint', speed: 6, color: css(lite(v.light, 0.5)) }, { n: n(10), kind: 'star', speed: 4, color: css(PAL.white) }]
    case 'confetti': return [{ n: n(26), kind: 'confetti', speed: 11, up: 3 }]
    default: return []
  }
}

export interface TypeParticle { kind: TypeKind; x: number; y: number; vx: number; size: number; rgb: RGB; color: string; life: number; r2: number }

/** Extra movement of a type particle after the motion's gravity and drag (an ember flickers sideways as it rises). */
export function driftTypeParticle(p: TypeParticle, u: number, dt: number) {
  if (p.kind === 'ember') p.vx += Math.sin(p.life * 0.15 + p.r2) * 0.03 * u * dt
}

/**
 * Draws one type particle: a coin turning on its edge (darker rim, bright face, a glint), a small swaying heart, or a glowing
 * ember. `glow` is the motion's soft-light sprite. Leaves the context's alpha and blend mode for the caller to reset.
 */
export function drawTypeParticle(ctx: CanvasRenderingContext2D, p: TypeParticle, alpha: number, glow: (c: RGB) => CanvasImageSource | null) {
  if (p.kind === 'ember') {
    ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = alpha * (0.7 + 0.3 * Math.sin(p.life * 0.6 + p.r2))
    const g = glow(p.rgb), s = p.size * 2.2
    if (g) ctx.drawImage(g, p.x - s, p.y - s, s * 2, s * 2)
    return
  }
  ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = alpha
  ctx.save(); ctx.translate(p.x, p.y)
  const s = p.size
  if (p.kind === 'coin') {
    const turn = Math.cos(p.r2)
    ctx.scale(Math.max(0.12, Math.abs(turn)), 1)
    ctx.fillStyle = css(dark(p.rgb, 0.35)); ctx.beginPath(); ctx.arc(0, 0, s, 0, Math.PI * 2); ctx.fill()
    ctx.fillStyle = css(turn > 0 ? p.rgb : lite(p.rgb, 0.2)); ctx.beginPath(); ctx.arc(0, 0, s * 0.8, 0, Math.PI * 2); ctx.fill()
    ctx.fillStyle = css(lite(p.rgb, 0.6), 0.9); ctx.beginPath(); ctx.arc(-s * 0.25, -s * 0.3, s * 0.22, 0, Math.PI * 2); ctx.fill()
  } else {
    ctx.rotate(Math.sin(p.life * 0.08 + p.r2) * 0.35)
    ctx.fillStyle = p.color; ctx.beginPath(); ctx.moveTo(0, s * 0.9)
    ctx.bezierCurveTo(-s * 1.3, -s * 0.1, -s * 0.6, -s * 1.1, 0, -s * 0.4); ctx.bezierCurveTo(s * 0.6, -s * 1.1, s * 1.3, -s * 0.1, 0, s * 0.9); ctx.fill()
  }
  ctx.restore()
}
