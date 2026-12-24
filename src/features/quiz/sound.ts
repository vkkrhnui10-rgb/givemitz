/**
 * Game sound on this device: the band (band.ts), three volumes the player controls (host voice, music, effects), and the clock.
 * Music starts on the server's beat, so the lights of every phone pulse with the music of the big screen, and it ducks while the host talks.
 * Browsers only allow sound after a tap, so the context starts from the player's own "join" / "sound on" tap.
 */
import { Band, STEP, type FxKind, type Track } from './band'
import { BEAT_MS, MOOD, tensionAt } from './beat'
import type { Theme } from './engine'

export type Mix = { voice: number; music: number; fx: number }
const KEY = 'givemitz:quiz:mix'
export const readMix = (): Mix => { try { const m = JSON.parse(localStorage.getItem(KEY) || 'null'); if (m && typeof m.music === 'number') return m } catch { /* ignore */ } return { voice: 1, music: 0.5, fx: 0.8 } }
const writeMix = (m: Mix) => { try { localStorage.setItem(KEY, JSON.stringify(m)) } catch { /* ignore */ } }

/** notes are handed to the browser this far ahead, so a busy page never makes the rhythm stumble */
const AHEAD = 0.25
class Sound {
  ctx: AudioContext | null = null
  voice: GainNode | null = null
  mix: Mix = readMix()
  private music: GainNode | null = null
  private fx: GainNode | null = null
  private duck: GainNode | null = null
  private band: Band | null = null
  private effects: Band | null = null
  private track: Track | null = null
  private timer: ReturnType<typeof setInterval> | null = null
  private next = 0
  private i = 0
  private offset = 0
  private mood: Theme = 'classic'
  private ends: { at: number; total: number } | null = null
  private subs = new Set<() => void>()
  /** tells when sound starts or stops being heard. A call or a locked phone stops it, and the screen must know. */
  watch = (f: () => void) => { this.subs.add(f); return () => { this.subs.delete(f) } }
  isOn = () => this.on
  private wake = () => { const c = this.ctx; if (c && c.state !== 'running' && !document.hidden) c.resume().catch(() => {}) }

  /** Call from a tap. Returns false where Web Audio is missing (the game works silently). */
  unlock(): boolean {
    if (this.ctx) { this.wake(); return true }
    const C = (window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext)
    if (!C) return false
    const ctx = (this.ctx = new C())
    ctx.onstatechange = () => this.subs.forEach((f) => f())
    // back from a call or from sleep: by itself where the phone allows it, or else with the next touch
    document.addEventListener('visibilitychange', this.wake); document.addEventListener('pointerdown', this.wake, true)
    const glue = ctx.createDynamicsCompressor()
    glue.threshold.value = -14; glue.ratio.value = 4; glue.attack.value = 0.004; glue.release.value = 0.16
    glue.connect(ctx.destination)
    this.duck = ctx.createGain(); this.duck.connect(glue)
    this.music = ctx.createGain(); this.music.connect(this.duck)
    this.fx = ctx.createGain(); this.fx.connect(glue)
    this.voice = ctx.createGain(); this.voice.connect(ctx.destination)
    this.effects = new Band(ctx, this.fx)
    this.theme(this.mood)
    this.apply(this.mix)
    if (this.track) this.start()
    return true
  }
  get on() { return !!this.ctx && this.ctx.state === 'running' }
  /** keep = false: this screen only (the big screen never plays the host's voice, and that is not the player's choice) */
  apply(m: Mix, keep = true) {
    const silent = this.mix.music === 0
    this.mix = m; if (keep) writeMix(m)
    const t = this.ctx?.currentTime ?? 0
    this.music?.gain.setTargetAtTime(m.music * 2.2, t, 0.05)
    this.fx?.gain.setTargetAtTime(m.fx * 0.9, t, 0.05)
    this.voice?.gain.setTargetAtTime(m.voice, t, 0.05)
    if (silent && m.music > 0 && this.track) this.start()
  }
  /** the server clock (ms to add to this device's clock) */
  clock(offset: number) { this.offset = offset }
  theme(t: Theme) { this.mood = t; for (const b of [this.band, this.effects]) if (b) { b.key = MOOD[t].key; b.drums = MOOD[t].drums } }
  /** the open question's buzzer (server ms) and its length: the music builds toward it by itself */
  deadline(at: number | null, total = 0) { this.ends = at === null ? null : { at, total } }
  /** host speaking level 0..1 → music down to 25% while above the threshold, back up slowly */
  hostLevel(level: number) {
    if (!this.duck || !this.ctx) return
    this.duck.gain.setTargetAtTime(level > 0.08 ? 0.25 : 1, this.ctx.currentTime, level > 0.08 ? 0.08 : 0.6)
  }
  setLoop(l: Track | null) {
    if (l === this.track) return
    this.track = l
    this.start()
  }
  private start() {
    if (this.timer) { clearInterval(this.timer); this.timer = null }
    const c = this.ctx
    if (!c || !this.music) return
    if (this.band) { const old = this.band.out; old.gain.setTargetAtTime(0, c.currentTime, 0.09); setTimeout(() => old.disconnect(), 2600); this.band = null }
    if (!this.track || this.mix.music === 0) return
    this.band = new Band(c, this.music); this.theme(this.mood)
    const now = Date.now() + this.offset
    this.next = c.currentTime + (BEAT_MS - ((now + 40) % BEAT_MS) + 40) / 1000
    this.i = 0
    this.timer = setInterval(this.pump, 50); this.pump()
  }
  private pump = () => {
    const c = this.ctx
    if (!c || !this.band || !this.track || c.state !== 'running') return
    if (this.next < c.currentTime - 0.3) { const skip = Math.ceil((c.currentTime - this.next) / STEP / 4) * 4; this.i += skip; this.next += skip * STEP } // the tab slept: rejoin on the beat
    while (this.next < c.currentTime + AHEAD) {
      const x = this.ends ? tensionAt(this.ends.at - (Date.now() + this.offset) - (this.next - c.currentTime) * 1000, this.ends.total) : 0
      this.band.step(this.track, this.i++, this.next, x)
      this.next += STEP
    }
  }
  play(kind: FxKind, n = 0) { if (this.ctx && this.effects && this.mix.fx > 0 && this.ctx.state === 'running') this.effects.fx(kind, this.ctx.currentTime + 0.01, n) }
  stopAll() { this.setLoop(null) }
}
export const sound = new Sound()
