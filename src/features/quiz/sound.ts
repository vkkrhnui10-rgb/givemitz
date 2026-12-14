/**
 * Game sound, made on the device (Web Audio): no audio files to download, nothing licensed, nothing sent over the network.
 * Three separate volumes the player controls: host voice, music, effects. Music ducks while the host talks.
 * Browsers only allow sound after a tap, so the context starts from the player's own "join" / "sound on" tap.
 */
export type Mix = { voice: number; music: number; fx: number }
const KEY = 'givemitz:quiz:mix'
export const readMix = (): Mix => { try { const m = JSON.parse(localStorage.getItem(KEY) || 'null'); if (m && typeof m.music === 'number') return m } catch { /* ignore */ } return { voice: 1, music: 0.5, fx: 0.8 } }
export const writeMix = (m: Mix) => { try { localStorage.setItem(KEY, JSON.stringify(m)) } catch { /* ignore */ } }

type Loop = 'lobby' | 'question' | 'board' | 'podium' | null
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
  /** a burst of noise: hi-hats, whooshes */
  private noise(at: number, dur: number, bus: GainNode | null, vol: number, hp = 6000, sweep = 0) {
    if (!this.ctx || !bus) return
    const n = Math.max(1, Math.floor(this.ctx.sampleRate * dur)), buf = this.ctx.createBuffer(1, n, this.ctx.sampleRate), d = buf.getChannelData(0)
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1
    const src = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter(), g = this.ctx.createGain()
    src.buffer = buf; f.type = sweep ? 'bandpass' : 'highpass'; f.frequency.setValueAtTime(hp, at)
    if (sweep) f.frequency.exponentialRampToValueAtTime(sweep, at + dur)
    g.gain.setValueAtTime(vol, at); g.gain.exponentialRampToValueAtTime(0.001, at + dur)
    src.connect(f); f.connect(g); g.connect(bus); src.start(at)
  }
  private kick(at: number, bus: GainNode | null, vol = 1) {
    if (!this.ctx || !bus) return
    const o = this.ctx.createOscillator(), g = this.ctx.createGain()
    o.frequency.setValueAtTime(150, at); o.frequency.exponentialRampToValueAtTime(45, at + 0.12)
    g.gain.setValueAtTime(vol, at); g.gain.exponentialRampToValueAtTime(0.001, at + 0.16)
    o.connect(g); g.connect(bus); o.start(at); o.stop(at + 0.2)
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
    // tempi and keys follow the feel of a live game show: lobby ~103 bpm (C), question 144 (F), board ~89 (D), podium 152 (G). Notes are our own.
    const i = this.step
    if (this.loop === 'lobby') {
      const chords = [[262, 330, 392], [196, 247, 294], [220, 262, 330], [175, 220, 262]]
      const c = chords[Math.floor(i / 8) % 4], k = i % 8
      if (k % 4 === 0) this.kick(t, this.music, 0.9)
      if (k % 2 === 1) this.noise(t, 0.04, this.music, 0.25)
      this.tone(c[k % 3] * 2, t, 0.24, 'triangle', this.music, 0.55)
      if (k === 0) this.tone(c[0] / 2, t, 1, 'sine', this.music, 0.9)
      this.step++; this.loopTimer = setTimeout(this.tick, 291)
    } else if (this.loop === 'question') {
      const k = i % 16, riff = [175, 208, 262, 208, 175, 208, 311, 262], up = Math.floor(i / 16) % 2 ? 2 : 1
      if (k % 4 === 0) this.kick(t, this.music, 1)
      this.noise(t, 0.03, this.music, k % 2 ? 0.3 : 0.15)
      if (k % 2 === 0) this.tone(riff[(k / 2) % 8] * up, t, 0.1, 'square', this.music, 0.22)
      if (k % 8 === 0) this.tone(87, t, 0.5, 'sawtooth', this.music, 0.35)
      this.step++; this.loopTimer = setTimeout(this.tick, 104)
    } else if (this.loop === 'board') {
      const chords = [[294, 349, 440], [262, 330, 392], [233, 294, 349], [220, 277, 330]]
      const c = chords[Math.floor(i / 8) % 4], k = i % 8
      if (k % 4 === 0) this.kick(t, this.music, 0.7)
      if (k % 4 === 2) this.noise(t, 0.08, this.music, 0.22, 2500)
      this.tone(c[[0, 1, 2, 1][k % 4]], t, 0.3, 'triangle', this.music, 0.5)
      if (k === 0) this.tone(c[0] / 2, t, 1.2, 'sine', this.music, 0.9)
      this.step++; this.loopTimer = setTimeout(this.tick, 337)
    } else {
      // podium: a bright, driving celebration
      const chords = [[392, 494, 587], [523, 659, 784], [587, 740, 880], [330, 392, 494]]
      const c = chords[Math.floor(i / 8) % 4], k = i % 8
      if (k % 2 === 0) this.kick(t, this.music, 1)
      this.noise(t, 0.04, this.music, k % 2 ? 0.35 : 0.2)
      this.tone(c[k % 3] * (k > 3 ? 2 : 1), t, 0.18, 'sawtooth', this.music, 0.22)
      if (k === 0) { this.tone(c[0] / 2, t, 0.9, 'triangle', this.music, 0.6); c.forEach((n) => this.tone(n, t, 0.9, 'triangle', this.music, 0.25)) }
      this.step++; this.loopTimer = setTimeout(this.tick, 197)
    }
  }
  play(kind: 'tick' | 'board' | 'tap' | 'lock' | 'right' | 'wrong' | 'reveal' | 'count' | 'go' | 'join' | 'drum' | 'win' | 'clap' | 'wow') {
    if (!this.ctx) return
    const t = this.ctx.currentTime + 0.01
    const f = this.fx
    switch (kind) {
      case 'clap': for (let i = 0; i < 26; i++) this.noise(t + i * 0.055 + ((i * 37) % 7) * 0.006, 0.045, f, 0.55 - i * 0.012, 1800); break
      case 'wow': [330, 392, 494, 659, 784].forEach((n, i) => this.tone(n, t + i * 0.07, 0.25, 'triangle', f, 0.55)); this.tone(988, t + 0.38, 0.6, 'sine', f, 0.4); break
      case 'tick': this.tone(1200, t, 0.05, 'square', f, 0.35); this.tone(600, t + 0.01, 0.08, 'sine', f, 0.5); break
      case 'board': this.noise(t, 0.35, f, 0.5, 400, 4000); [392, 523, 659].forEach((n, i) => this.tone(n, t + 0.28 + i * 0.07, 0.2, 'triangle', f, 0.5)); break
      case 'tap': this.tone(880, t, 0.06, 'sine', f, 0.5); break
      case 'join': this.tone(660, t, 0.08, 'triangle', f, 0.4); this.tone(990, t + 0.07, 0.1, 'triangle', f, 0.4); break
      case 'lock': this.tone(520, t, 0.12, 'square', f, 0.25); this.tone(390, t + 0.1, 0.18, 'square', f, 0.25); break
      case 'count': this.tone(600, t, 0.15, 'sine', f, 0.7); break
      case 'go': [523, 659, 784, 1046].forEach((n, i) => this.tone(n, t + i * 0.06, 0.25, 'triangle', f, 0.6)); break
      case 'right': [659, 784, 1046, 1319].forEach((n, i) => this.tone(n, t + i * 0.07, 0.28, 'triangle', f, 0.7)); this.noise(t + 0.2, 0.2, f, 0.25, 7000); break
      case 'wrong': this.tone(330, t, 0.2, 'sine', f, 0.5); this.tone(294, t + 0.16, 0.3, 'sine', f, 0.5); break
      case 'reveal': this.tone(392, t, 0.12, 'triangle', f, 0.5); this.tone(784, t + 0.12, 0.35, 'triangle', f, 0.6); break
      case 'drum': for (let i = 0; i < 14; i++) this.tone(120 + (i % 2) * 20, t + i * 0.09, 0.08, 'sine', f, 0.6 + i * 0.02); break
      case 'win': [523, 659, 784, 659, 784, 1046].forEach((n, i) => this.tone(n, t + i * 0.13, i === 5 ? 0.9 : 0.2, 'triangle', f, 0.7)); [523, 659, 784, 1046].forEach((n) => this.tone(n, t + 0.78, 1.2, 'sawtooth', f, 0.18)); this.kick(t + 0.78, f, 1); this.noise(t + 0.78, 0.5, f, 0.4, 3000); break
    }
  }
  stopAll() { this.setLoop(null) }
}
export const sound = new Sound()
