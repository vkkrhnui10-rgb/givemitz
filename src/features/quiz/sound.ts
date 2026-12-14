/**
 * Game sound, made on the device (Web Audio): no audio files to download, nothing licensed, nothing sent over the network.
 * Three separate volumes the player controls: host voice, music, effects. Music ducks while the host talks.
 * Browsers only allow sound after a tap, so the context starts from the player's own "join" / "sound on" tap.
 */
export type Mix = { voice: number; music: number; fx: number }
const KEY = 'givemitz:quiz:mix'
export const readMix = (): Mix => { try { const m = JSON.parse(localStorage.getItem(KEY) || 'null'); if (m && typeof m.music === 'number') return m } catch { /* ignore */ } return { voice: 1, music: 0.5, fx: 0.8 } }
export const writeMix = (m: Mix) => { try { localStorage.setItem(KEY, JSON.stringify(m)) } catch { /* ignore */ } }

type Loop = 'lobby' | 'question' | null
class Sound {
  ctx: AudioContext | null = null
  music: GainNode | null = null
  fx: GainNode | null = null
  voice: GainNode | null = null
  duck: GainNode | null = null
  mix: Mix = readMix()
  private loop: Loop = null
  private loopTimer: ReturnType<typeof setTimeout> | null = null
  private step = 0

  /** Call from a tap. Returns false where Web Audio is missing (the game works silently). */
  unlock(): boolean {
    if (this.ctx) { void this.ctx.resume(); return true }
    const C = (window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext)
    if (!C) return false
    const ctx = new C()
    this.ctx = ctx
    this.duck = ctx.createGain(); this.duck.connect(ctx.destination)
    this.music = ctx.createGain(); this.music.connect(this.duck)
    this.fx = ctx.createGain(); this.fx.connect(ctx.destination)
    this.voice = ctx.createGain(); this.voice.connect(ctx.destination)
    this.apply(this.mix)
    return true
  }
  get on() { return !!this.ctx && this.ctx.state === 'running' }
  apply(m: Mix) {
    this.mix = m; writeMix(m)
    const t = this.ctx?.currentTime ?? 0
    this.music?.gain.setTargetAtTime(m.music * 0.22, t, 0.05)
    this.fx?.gain.setTargetAtTime(m.fx * 0.5, t, 0.05)
    this.voice?.gain.setTargetAtTime(m.voice, t, 0.05)
  }
  /** host speaking level 0..1 → music down to 25% while above the threshold, back up slowly */
  hostLevel(level: number) {
    if (!this.duck || !this.ctx) return
    this.duck.gain.setTargetAtTime(level > 0.08 ? 0.25 : 1, this.ctx.currentTime, level > 0.08 ? 0.08 : 0.6)
  }
  private tone(freq: number, at: number, dur: number, type: OscillatorType, bus: GainNode | null, vol = 1) {
    if (!this.ctx || !bus) return
    const o = this.ctx.createOscillator(), g = this.ctx.createGain()
    o.type = type; o.frequency.value = freq
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(vol, at + 0.01); g.gain.exponentialRampToValueAtTime(0.001, at + dur)
    o.connect(g); g.connect(bus); o.start(at); o.stop(at + dur + 0.02)
  }
  setLoop(l: Loop) {
    if (l === this.loop) return
    this.loop = l; this.step = 0
    if (this.loopTimer) clearTimeout(this.loopTimer)
    if (l && this.ctx) this.tick()
  }
  private tick = () => {
    if (!this.ctx || !this.loop) return
    const t = this.ctx.currentTime + 0.02
    if (this.loop === 'lobby') {
      // a bright I–V–vi–IV arpeggio, original
      const chords = [[262, 330, 392], [196, 247, 294], [220, 262, 330], [175, 220, 262]]
      const c = chords[Math.floor(this.step / 4) % 4], n = c[this.step % 3]
      this.tone(n * 2, t, 0.28, 'triangle', this.music, 0.6)
      if (this.step % 4 === 0) this.tone(c[0] / 2, t, 0.6, 'sine', this.music, 0.9)
      this.step++; this.loopTimer = setTimeout(this.tick, 230)
    } else {
      // tension pulse while a question is open
      this.tone(this.step % 2 ? 660 : 440, t, 0.07, 'square', this.music, 0.25)
      if (this.step % 8 === 0) this.tone(110, t, 0.3, 'sine', this.music, 0.9)
      this.step++; this.loopTimer = setTimeout(this.tick, 250)
    }
  }
  play(kind: 'tap' | 'lock' | 'right' | 'wrong' | 'reveal' | 'count' | 'go' | 'join' | 'drum' | 'win') {
    if (!this.ctx) return
    const t = this.ctx.currentTime + 0.01
    const f = this.fx
    switch (kind) {
      case 'tap': this.tone(880, t, 0.06, 'sine', f, 0.5); break
      case 'join': this.tone(660, t, 0.08, 'triangle', f, 0.4); this.tone(990, t + 0.07, 0.1, 'triangle', f, 0.4); break
      case 'lock': this.tone(520, t, 0.12, 'square', f, 0.25); this.tone(390, t + 0.1, 0.18, 'square', f, 0.25); break
      case 'count': this.tone(600, t, 0.15, 'sine', f, 0.7); break
      case 'go': [523, 659, 784, 1046].forEach((n, i) => this.tone(n, t + i * 0.06, 0.25, 'triangle', f, 0.6)); break
      case 'right': [659, 784, 1046].forEach((n, i) => this.tone(n, t + i * 0.08, 0.25, 'triangle', f, 0.7)); break
      case 'wrong': this.tone(330, t, 0.2, 'sine', f, 0.5); this.tone(294, t + 0.16, 0.3, 'sine', f, 0.5); break
      case 'reveal': this.tone(392, t, 0.12, 'triangle', f, 0.5); this.tone(784, t + 0.12, 0.35, 'triangle', f, 0.6); break
      case 'drum': for (let i = 0; i < 14; i++) this.tone(120 + (i % 2) * 20, t + i * 0.09, 0.08, 'sine', f, 0.6 + i * 0.02); break
      case 'win': [523, 659, 784, 659, 784, 1046].forEach((n, i) => this.tone(n, t + i * 0.13, i === 5 ? 0.9 : 0.2, 'triangle', f, 0.7)); break
    }
  }
  stopAll() { this.setLoop(null) }
}
export const sound = new Sound()
