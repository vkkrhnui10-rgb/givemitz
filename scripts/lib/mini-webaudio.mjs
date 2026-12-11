// A tiny offline Web Audio subset (dev tool only) so the preview clips carry the REAL sound.ts output.
// Supports what sound.ts uses: oscillators (sine/triangle/square/sawtooth), gains, biquads (lowpass/highpass/bandpass), buffer
// sources, a dynamics compressor (as a limiter) and AudioParam automation (set / linear / exponential ramps, cancel).
// The clock is set by the caller (`ctx.time = seconds`) before each scheduled call; renderWav() mixes everything offline.
class Param {
  constructor(v, c) { this.base = v; this.ev = []; this.c = c }
  // like the browser: the current value of the automation at the context's time
  get value() { return this.at(this.c ? this.c.time : 0) }
  set value(v) { this.base = v }
  add(e) { this.ev.push(e); this.ev.sort((a, b) => a.t - b.t); return this }
  setValueAtTime(v, t) { return this.add({ k: 's', t, v }) }
  linearRampToValueAtTime(v, t) { return this.add({ k: 'l', t, v }) }
  exponentialRampToValueAtTime(v, t) { return this.add({ k: 'e', t, v }) }
  cancelScheduledValues(t) { this.ev = this.ev.filter((e) => e.t < t); return this }
  at(t) {
    let t0 = 0, v0 = this.base
    for (const e of this.ev) {
      if (e.k === 's') { if (e.t <= t) { t0 = e.t; v0 = e.v; continue } return v0 }
      if (t >= e.t) { t0 = e.t; v0 = e.v; continue }
      const u = (t - t0) / Math.max(1e-9, e.t - t0)
      if (e.k === 'l') return v0 + (e.v - v0) * u
      return v0 > 0 && e.v > 0 ? v0 * Math.pow(e.v / v0, u) : v0 + (e.v - v0) * u
    }
    return v0
  }
}
class Node {
  constructor(c) { this.c = c; this.ins = []; this.i = -1; this.v = 0 }
  connect(n) { n.ins.push(this); return n }
  disconnect() {}
  input(i) { let s = 0; for (const n of this.ins) s += n.out(i); return s }
  out(i) { if (this.i !== i) { this.i = i; this.v = this.calc(i) } return this.v }
  calc(i) { return this.input(i) }
}
class Src extends Node {
  constructor(c) { super(c); this.t0 = Infinity; this.t1 = Infinity }
  start(t = 0) { this.t0 = t }
  stop(t = 0) { this.t1 = t }
  live(t) { return t >= this.t0 && t < this.t1 }
}
class Osc extends Src {
  constructor(c) { super(c); this.type = 'sine'; this.frequency = new Param(440, c); this.ph = 0 }
  calc(i) {
    const t = i / this.c.sampleRate; if (!this.live(t)) return 0
    this.ph = (this.ph + this.frequency.at(t) / this.c.sampleRate) % 1
    const p = this.ph
    switch (this.type) { case 'square': return p < 0.5 ? 1 : -1; case 'sawtooth': return 2 * p - 1; case 'triangle': return 1 - 4 * Math.abs(p - 0.5); default: return Math.sin(p * 2 * Math.PI) }
  }
}
class Buf extends Src {
  constructor(c) { super(c); this.buffer = null }
  calc(i) { const t = i / this.c.sampleRate; if (!this.live(t) || !this.buffer) return 0; return this.buffer.d[i - Math.round(this.t0 * this.c.sampleRate)] ?? 0 }
}
class Gain extends Node { constructor(c) { super(c); this.gain = new Param(1, c) } calc(i) { const s = this.input(i); return s === 0 ? 0 : s * this.gain.at(i / this.c.sampleRate) } }
class Biquad extends Node {
  constructor(c) { super(c); this.type = 'lowpass'; this.frequency = new Param(350, c); this.Q = new Param(1, c); this.x1 = this.x2 = this.y1 = this.y2 = 0 }
  calc(i) {
    const x = this.input(i), t = i / this.c.sampleRate
    if (x === 0 && this.y1 === 0 && this.y2 === 0 && this.x1 === 0) return 0
    const f = Math.min(this.c.sampleRate * 0.45, Math.max(10, this.frequency.at(t))), q = Math.max(0.0001, this.Q.at(t))
    const w = 2 * Math.PI * f / this.c.sampleRate, al = Math.sin(w) / (2 * q), cs = Math.cos(w)
    let b0, b1, b2
    if (this.type === 'highpass') { b0 = (1 + cs) / 2; b1 = -(1 + cs); b2 = b0 } else if (this.type === 'bandpass') { b0 = al; b1 = 0; b2 = -al } else { b0 = (1 - cs) / 2; b1 = 1 - cs; b2 = b0 }
    const a0 = 1 + al, a1 = -2 * cs, a2 = 1 - al
    const y = (b0 * x + b1 * this.x1 + b2 * this.x2 - a1 * this.y1 - a2 * this.y2) / a0
    this.x2 = this.x1; this.x1 = x; this.y2 = this.y1; this.y1 = Math.abs(y) < 1e-12 ? 0 : y
    return this.y1
  }
}
class Comp extends Node {
  constructor(c) { super(c); this.threshold = new Param(-24, c); this.knee = new Param(30, c); this.ratio = new Param(12, c); this.attack = new Param(0.003, c); this.release = new Param(0.25, c); this.env = 0 }
  calc(i) {
    // like the browser's compressor: the gain follows the signal 6 ms ahead of what is heard (lookahead)
    const sr = this.c.sampleRate, la = Math.round(sr * 0.006)
    this.buf ??= new Float32Array(la + 1)
    const xin = this.input(i), x = this.buf[i % (la + 1)]; this.buf[i % (la + 1)] = xin
    const a = Math.abs(xin)
    const k = a > this.env ? 1 - Math.exp(-1 / (sr * this.attack.base)) : 1 - Math.exp(-1 / (sr * this.release.base))
    this.env += (a - this.env) * k
    const db = 20 * Math.log10(this.env + 1e-9), th = this.threshold.base
    const gr = db > th ? (th + (db - th) / this.ratio.base) - db : 0
    return x * Math.pow(10, gr / 20)
  }
}
export class MiniAudioContext {
  constructor(sampleRate = 48000) { this.sampleRate = sampleRate; this.time = 0; this.state = 'running'; this.destination = new Node(this) }
  get currentTime() { return this.time }
  resume() { return Promise.resolve() }
  createOscillator() { return new Osc(this) }
  createGain() { return new Gain(this) }
  createBiquadFilter() { return new Biquad(this) }
  createDynamicsCompressor() { return new Comp(this) }
  createBufferSource() { return new Buf(this) }
  createBuffer(_ch, len) { const d = new Float32Array(len); return { d, length: len, getChannelData: () => d } }
  /** Mix `seconds` of audio to a 16-bit mono WAV; returns the buffer and the peak level. */
  renderWav(seconds) {
    const n = Math.ceil(seconds * this.sampleRate), pcm = Buffer.alloc(44 + n * 2)
    let peak = 0
    for (let i = 0; i < n; i++) { const v = Math.max(-1, Math.min(1, this.destination.out(i))); peak = Math.max(peak, Math.abs(v)); pcm.writeInt16LE(Math.round(v * 32767), 44 + i * 2) }
    pcm.write('RIFF', 0); pcm.writeUInt32LE(36 + n * 2, 4); pcm.write('WAVE', 8); pcm.write('fmt ', 12); pcm.writeUInt32LE(16, 16); pcm.writeUInt16LE(1, 20); pcm.writeUInt16LE(1, 22)
    pcm.writeUInt32LE(this.sampleRate, 24); pcm.writeUInt32LE(this.sampleRate * 2, 28); pcm.writeUInt16LE(2, 32); pcm.writeUInt16LE(16, 34); pcm.write('data', 36); pcm.writeUInt32LE(n * 2, 40)
    this.peak = peak
    return pcm
  }
}
