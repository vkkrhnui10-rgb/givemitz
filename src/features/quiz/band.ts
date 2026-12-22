/**
 * The GiveMitz Live band: original music and effects, played by synthesizers on the device. Nothing is downloaded and nothing is licensed.
 * One melody (A-D-F#-A) is the show's signature: it hides in the lobby tune, rings on a right answer and becomes the winner's anthem.
 * Works on any audio context, so a track can also be rendered offline and measured.
 */
export type Track = 'lobby' | 'listen' | 'question' | 'board' | 'suspense' | 'podium'
export type FxKind = 'tick' | 'board' | 'tap' | 'lock' | 'right' | 'wrong' | 'reveal' | 'count' | 'go' | 'join' | 'drum' | 'win' | 'clap' | 'wow' | 'out' | 'hit' | 'pop' | 'slam' | 'double' | 'rise'

/** sixteenth note at 120 */
export const STEP = 0.125
const hz = (n: number) => 440 * 2 ** ((n - 69) / 12)

type Osc = OscillatorType
interface Note { type: Osc; det?: number[]; cut?: number; cutTo?: number; q?: number; a?: number; d: number; vol: number; echo?: number; room?: number; pan?: number }

export class Band {
  readonly out: GainNode
  private room: ConvolverNode
  private echo: DelayNode
  private hiss: AudioBuffer
  key = 0
  drums = 1
  readonly ctx: BaseAudioContext

  constructor(ctx: BaseAudioContext, dest: AudioNode) {
    this.ctx = ctx
    this.out = ctx.createGain(); this.out.connect(dest)
    const sr = ctx.sampleRate
    this.hiss = ctx.createBuffer(1, sr, sr)
    const h = this.hiss.getChannelData(0)
    for (let i = 0; i < sr; i++) h[i] = Math.random() * 2 - 1
    // a hall made of decaying noise: 1.6 s
    const n = Math.floor(sr * 1.6), ir = ctx.createBuffer(2, n, sr)
    for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 3.2 }
    this.room = ctx.createConvolver(); this.room.buffer = ir
    const wet = ctx.createGain(); wet.gain.value = 0.5
    this.room.connect(wet); wet.connect(this.out)
    this.echo = ctx.createDelay(1); this.echo.delayTime.value = STEP * 3
    const back = ctx.createGain(); back.gain.value = 0.32
    const dark = ctx.createBiquadFilter(); dark.type = 'lowpass'; dark.frequency.value = 2600
    this.echo.connect(dark); dark.connect(back); back.connect(this.echo); dark.connect(this.out); dark.connect(this.room)
  }

  private send(g: AudioNode, o: { echo?: number; room?: number; pan?: number }) {
    let last = g
    if (o.pan) { const p = this.ctx.createStereoPanner(); p.pan.value = o.pan; g.connect(p); last = p }
    last.connect(this.out)
    for (const [bus, v] of [[this.echo, o.echo], [this.room, o.room]] as const) if (v) { const s = this.ctx.createGain(); s.gain.value = v; last.connect(s); s.connect(bus) }
  }
  private note(n: number, t: number, o: Note) {
    const c = this.ctx, g = c.createGain(), a = o.a ?? 0.005
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(o.vol, t + a); g.gain.exponentialRampToValueAtTime(0.0008, t + Math.max(o.d, a + 0.02))
    let into: AudioNode = g
    if (o.cut) {
      const f = c.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = o.q ?? 0.8
      f.frequency.setValueAtTime(o.cut, t); if (o.cutTo) f.frequency.exponentialRampToValueAtTime(o.cutTo, t + o.d)
      f.connect(g); into = f
    }
    for (const det of o.det ?? [0]) { const v = c.createOscillator(); v.type = o.type; v.frequency.value = hz(n); v.detune.value = det; v.connect(into); v.start(t); v.stop(t + o.d + 0.05) }
    this.send(g, o)
  }
  private noise(t: number, d: number, vol: number, type: BiquadFilterType, f0: number, f1 = f0, o: { q?: number; room?: number; pan?: number; a?: number } = {}) {
    const c = this.ctx, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain()
    s.buffer = this.hiss; s.loop = true
    f.type = type; f.Q.value = o.q ?? 0.7; f.frequency.setValueAtTime(f0, t); if (f1 !== f0) f.frequency.exponentialRampToValueAtTime(f1, t + d)
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + (o.a ?? 0.002)); g.gain.exponentialRampToValueAtTime(0.0008, t + d)
    s.connect(f); f.connect(g); this.send(g, o); s.start(t, Math.random() * 0.5); s.stop(t + d + 0.03)
  }
  private thump(t: number, from: number, to: number, d: number, vol: number, room = 0) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain()
    o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + d * 0.45)
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0008, t + d)
    o.connect(g); this.send(g, { room }); o.start(t); o.stop(t + d + 0.03)
  }

  // ---- players
  private kick(t: number, v = 1) { this.thump(t, 165, 44, 0.3, 0.66 * v * this.drums); this.noise(t, 0.012, 0.25 * v * this.drums, 'highpass', 3000) }
  private clap(t: number, v = 1) { for (const [dt, k] of [[0, 0.5], [0.011, 0.6], [0.024, 1]]) this.noise(t + dt, dt === 0.024 ? 0.17 : 0.02, 0.42 * v * k * this.drums, 'bandpass', 1700, 1300, { q: 1.1, room: 0.25 }) }
  private hat(t: number, v = 1, open = false) { this.noise(t, open ? 0.16 : 0.035, 0.17 * v * this.drums, 'highpass', 8200, 8200, { pan: 0.25 }) }
  private tom(t: number, n: number, v = 1) { this.thump(t, hz(n) * 1.6, hz(n), 0.34, 0.6 * v * this.drums, 0.2) }
  private snare(t: number, v = 1) { this.noise(t, 0.13, 0.32 * v * this.drums, 'bandpass', 2400, 1500, { q: 0.6, room: 0.15 }); this.thump(t, 230, 170, 0.1, 0.22 * v * this.drums) }
  private bass(n: number, t: number, len = 1.6, v = 1) { this.note(n + this.key, t, { type: 'sawtooth', cut: 900, cutTo: 160, q: 3, d: STEP * len, vol: 0.34 * v }); this.note(n + this.key, t, { type: 'sine', d: STEP * len, vol: 0.38 * v }) }
  private pluck(n: number, t: number, v = 1, pan = 0) { this.note(n + this.key, t, { type: 'sawtooth', det: [-7, 7], cut: 3600, cutTo: 420, q: 2, d: 0.24, vol: 0.15 * v, echo: 0.3, room: 0.12, pan }) }
  private pad(ns: number[], t: number, len: number, v = 1, cut = 1100) { ns.forEach((n, i) => this.note(n + this.key, t, { type: 'sawtooth', det: [-11, 0, 11], cut, cutTo: cut * 0.7, d: STEP * len, a: 0.09, vol: 0.05 * v, room: 0.4, pan: (i - 1) * 0.4 })) }
  private lead(n: number, t: number, len: number, v = 1) { this.note(n + this.key, t, { type: 'square', det: [-5, 5], cut: 2600, cutTo: 1200, d: STEP * len + 0.08, a: 0.012, vol: 0.09 * v, echo: 0.32, room: 0.25 }); this.note(n + this.key, t, { type: 'triangle', d: STEP * len + 0.1, a: 0.012, vol: 0.2 * v, room: 0.25 }) }
  private brass(ns: number[], t: number, len: number, v = 1) { ns.forEach((n, i) => this.note(n + this.key, t, { type: 'sawtooth', det: [-9, 0, 9], cut: 700, cutTo: 3800, d: STEP * len, a: 0.02, vol: 0.08 * v, room: 0.35, pan: (i - ns.length / 2) * 0.25 })) }
  private bell(n: number, t: number, v = 1, pan = 0) {
    const c = this.ctx, car = c.createOscillator(), mod = c.createOscillator(), mg = c.createGain(), g = c.createGain(), f = hz(n + this.key)
    car.frequency.value = f; mod.frequency.value = f * 3.01
    mg.gain.setValueAtTime(f * 1.7, t); mg.gain.exponentialRampToValueAtTime(1, t + 0.5)
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.2 * v, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0008, t + 1.1)
    mod.connect(mg); mg.connect(car.frequency); car.connect(g); this.send(g, { echo: 0.15, room: 0.3, pan }); car.start(t); mod.start(t); car.stop(t + 1.15); mod.stop(t + 1.15)
  }

  /** One sixteenth of a track. `x` is the tension 0..1 (used by 'question' only). */
  step(track: Track, i: number, t: number, x = 0) {
    const s = i % 16, bar = Math.floor(i / 16), at = (...k: number[]) => k.includes(s)
    if (track === 'lobby') {
      // Dm Bb F C | Dm Bb Gm A7: friendly and bouncing, the tune joins on the second half
      const root = [38, 34, 41, 36, 38, 34, 43, 33][bar % 8], ch = [[62, 65, 69], [58, 62, 65], [60, 65, 69], [60, 64, 67], [62, 65, 69], [58, 62, 65], [58, 62, 67], [57, 61, 67]][bar % 8]
      if (at(0, 8) || (bar % 4 === 3 && s === 14)) this.kick(t, 0.8)
      if (at(4, 12)) this.clap(t, 0.65)
      if (s % 4 === 2) this.hat(t, 0.9, s === 14); else if (s % 2) this.hat(t, 0.28)
      if (at(0, 3, 6, 10, 14)) this.bass(root + (at(6, 14) ? 12 : 0), t, 1.8, 0.8)
      if (at(0, 3, 6, 8, 11, 14)) this.pluck(ch[(s * 5 + bar) % 3] + 12, t, 0.8, s % 3 ? 0.35 : -0.35)
      if (s === 0) this.pad(ch, t, 16, 0.9)
      const tune: Record<number, [number, number][]> = { 4: [[0, 69], [2, 74], [4, 77], [6, 76], [8, 74], [12, 69]], 5: [[0, 70], [2, 74], [4, 77], [6, 76], [8, 74], [12, 70]], 6: [[0, 74], [2, 77], [4, 79], [6, 77], [8, 74], [11, 72], [14, 70]], 7: [[0, 69], [2, 73], [4, 76], [6, 79], [8, 76], [12, 73]] }
      if (bar % 16 >= 4 || bar >= 16) for (const [k, n] of tune[bar % 8] ?? []) if (k === s) this.lead(n, t, 1.8, 0.75)
    } else if (track === 'listen') {
      // the host is reading: a heartbeat and air, far below the voice
      if (s === 0) this.pad([50, 57, 62], t, 16, 0.6, 520)
      if (at(0, 3)) this.thump(t, 80, 42, 0.24, 0.3 * this.drums)
      if (at(8)) this.bell(74 + [0, 1, 0, 3][bar % 4], t, 0.14, 0.3)
    } else if (track === 'question') {
      // one bass figure that never resolves; players come in as the time runs out
      const low = [38, 38, 39, 38, 38, 38, 36, 37][Math.floor(i / 2) % 8]
      if (s % 2 === 0) this.bass(low, t, 1.3, 0.6 + x * 0.35)
      if (s % 4 === 0) { this.noise(t, 0.03, 0.12 + x * 0.14, 'bandpass', s % 8 ? 1900 : 2700, 1500, { q: 9 }); this.thump(t, 110, 48, 0.2, (0.3 + x * 0.5) * this.drums) }
      if (s === 0 && bar % 2 === 0) this.pad(bar % 4 ? [51, 58, 63] : [50, 57, 62], t, 32, 0.7 + x * 0.6, 500 + x * 1900)
      if (x > 0.22) this.pluck([62, 65, 69, 74, 63, 69, 74, 77][i % 8] + (x > 0.7 ? 12 : 0), t, 0.3 + x * 0.6, i % 2 ? 0.4 : -0.4)
      if (x > 0.4) this.hat(t, s % 4 === 2 ? 0.9 : 0.35, s % 8 === 6)
      if (x > 0.55 && at(4, 12)) this.clap(t, 0.7)
      if (x > 0.7 && at(3, 6, 11, 14)) this.tom(t, at(3, 11) ? 45 : 41, 0.8)
      if (x > 0.86) { this.snare(t, 0.15 + (x - 0.86) * 4); if (s % 4 === 0) this.bell(86 + Math.round((x - 0.86) * 50), t, 0.35) }
    } else if (track === 'board') {
      // a race: galloping bass, Gm F Dm A7
      const root = [43, 41, 38, 33][bar % 4], ch = [[58, 62, 67], [57, 60, 65], [57, 62, 65], [57, 61, 64]][bar % 4]
      if (s % 4 === 0) this.kick(t, 0.8)
      if (at(4, 12)) this.clap(t, 0.8)
      if (s % 4 !== 1) this.bass(root + (s % 4 === 3 ? 12 : 0), t, 0.95, 0.7)
      this.hat(t, s % 4 === 2 ? 0.8 : 0.25)
      if (at(0, 3, 6, 11)) this.brass(ch, t, 1.4, 0.65)
      if (bar % 4 >= 2 && s % 2 === 0) this.pluck([74, 77, 81, 77, 79, 77, 74, 73][s / 2], t, 0.9)
    } else if (track === 'suspense') {
      // before the winner: timpani roll and a chord that leans forward
      this.thump(t, 92, 62, 0.16, (0.16 + ((i % 32) / 32) * 0.34) * (i % 2 ? 0.8 : 1), 0.25)
      if (s === 0) this.pad(bar % 2 ? [57, 61, 64, 67] : [57, 62, 64, 69], t, 16, 1.1, 900)
      if (at(0, 3)) this.thump(t, 75, 38, 0.3, 0.55)
    } else {
      // the anthem: D A Bm G, with the signature on top
      const root = [38, 33, 35, 43][bar % 4], ch = [[62, 66, 69], [61, 64, 69], [62, 66, 71], [59, 62, 67]][bar % 4]
      if (s % 4 === 0) this.kick(t, 1)
      if (at(4, 12)) this.clap(t, 1)
      this.hat(t, s % 4 === 2 ? 1 : 0.3, s % 4 === 2)
      if (s % 2 === 0) this.bass(root + (s % 4 === 2 ? 12 : 0), t, 1.4, 0.8)
      if (at(0, 6, 12)) this.brass(ch.map((n) => n + 12), t, at(12) ? 3 : 4, 0.8)
      if (s === 0) this.pad(ch, t, 16, 1.2, 2200)
      const tune: [number, number, number][][] = [[[0, 69, 2], [2, 74, 2], [4, 78, 2], [6, 81, 6], [12, 78, 4]], [[0, 76, 3], [3, 73, 3], [6, 76, 6], [12, 81, 4]], [[0, 83, 2], [2, 81, 2], [4, 78, 2], [6, 74, 6], [12, 78, 4]], [[0, 79, 3], [3, 78, 3], [6, 76, 6], [12, 73, 4]]]
      for (const [k, n, l] of tune[bar % 4]) if (k === s) this.lead(n, t, l, 1.15)
    }
  }

  /** One effect at time t. `n` climbs a scale (answers landing) or sets a length in seconds (rolls). */
  fx(k: FxKind, t: number, n = 0) {
    const scale = [62, 64, 66, 69, 71, 74, 76, 78, 81, 83, 86]
    switch (k) {
      case 'tick': this.noise(t, 0.035, 0.6, 'bandpass', 2600, 1700, { q: 8 }); this.thump(t, 420, 240, 0.06, 0.3); break
      case 'tap': this.thump(t, 640, 300, 0.09, 0.5); this.bell(81, t, 0.4); break
      case 'join': [69, 74, 78].forEach((m, i) => this.bell(m, t + i * 0.07, 0.6)); break
      case 'pop': this.thump(t, 300, 620, 0.09, 0.3); this.bell(scale[n % scale.length] + 12, t, 0.45, ((n * 7) % 9) / 9 - 0.5); break
      case 'lock': this.thump(t, 200, 36, 0.8, 1, 0.5); this.noise(t, 0.5, 0.4, 'lowpass', 1800, 120, { room: 0.4 }); this.brass([50, 51, 57], t, 5, 0.9); break
      case 'count': this.thump(t, 190, 62, 0.4, 0.9, 0.4); this.brass([50, 57, 62], t, 2.5, 1); this.bell(74, t, 0.5); break
      case 'go': this.brass([62, 66, 69, 74], t, 6, 1.3); [69, 74, 78, 81].forEach((m, i) => this.bell(m, t + i * 0.05, 0.7)); this.noise(t, 0.7, 0.35, 'highpass', 5000, 9000, { room: 0.4 }); this.thump(t, 170, 40, 0.5, 0.9, 0.3); break
      case 'slam': this.thump(t, 240, 38, 0.5, 1, 0.45); this.noise(t, 0.16, 0.45, 'bandpass', 900, 300, { room: 0.4 }); break
      case 'double': this.fx('slam', t); [74, 81, 74, 81, 86].forEach((m, i) => this.bell(m, t + 0.12 + i * 0.09, 0.7)); break
      case 'out': this.thump(t, 260 - n * 25, 70, 0.32, 0.8, 0.3); this.noise(t, 0.28, 0.32, 'bandpass', 1400, 220, { room: 0.3 }); break
      case 'reveal': this.fx('hit', t); break
      case 'hit': this.thump(t, 190, 36, 0.8, 1, 0.5); this.brass([50, 57, 62, 66, 69, 74], t, 9, 1.1); [69, 74, 78, 81].forEach((m, i) => this.bell(m + 12, t + 0.04 + i * 0.075, 0.8, i % 2 ? 0.4 : -0.4)); this.noise(t, 1.1, 0.4, 'highpass', 4200, 9000, { room: 0.5 }); break
      case 'right': [69, 74, 78, 81].forEach((m, i) => { this.bell(m, t + i * 0.085, 1); this.bell(m + 12, t + i * 0.085, 0.4) }); this.brass([62, 66, 69], t + 0.34, 5, 1); break
      case 'wrong': [65, 62].forEach((m, i) => { this.note(m, t + i * 0.17, { type: 'triangle', d: 0.4, vol: 0.4, room: 0.3 }) }); break
      case 'board': this.noise(t, 0.6, 0.9, 'bandpass', 300, 5200, { q: 1.2, a: 0.3, room: 0.3 }); this.brass([55, 62, 67], t + 0.5, 4, 1); break
      case 'rise': this.noise(t, 0.5, 0.35, 'bandpass', 500, 3800, { q: 1.4, a: 0.25 }); this.thump(t + 0.5, 180, 45, 0.45, 0.9, 0.4); this.brass([57, 62, 66], t + 0.5, 4, 1.1); break
      case 'drum': { const d = n || 2.2, m = Math.round(d / 0.0625); for (let i = 0; i < m; i++) this.snare(t + i * 0.0625, 0.25 + (i / m) * 0.9); this.noise(t, d, 0.4, 'bandpass', 300, 6000, { q: 1.5, a: d * 0.9 }); break }
      case 'win': this.thump(t, 200, 34, 1, 1, 0.6); this.noise(t, 2, 0.5, 'highpass', 3600, 9500, { room: 0.6 }); this.brass([50, 57, 62, 66, 69, 74, 78], t, 14, 1.2); [69, 74, 78, 81, 86, 90].forEach((m, i) => this.bell(m, t + i * 0.09, 1, i % 2 ? 0.5 : -0.5)); this.fx('clap', t + 0.4); break
      case 'wow': [57, 62, 66, 69].forEach((m, i) => this.note(m + this.key, t + i * 0.09, { type: 'sawtooth', det: [-8, 8], cut: 600, cutTo: 3000, d: 0.7, a: 0.12, vol: 0.22, room: 0.5 })); this.bell(86, t + 0.45, 0.8); break
      case 'clap': for (let i = 0; i < 90; i++) { const at = Math.random() * 2.4; this.noise(t + at, 0.035, 0.75 * (1 - at / 2.7), 'bandpass', 1100 + Math.random() * 1500, 1000, { q: 1.4, pan: Math.random() * 1.6 - 0.8, room: 0.12 }) } break
    }
  }
}
