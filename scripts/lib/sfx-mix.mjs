// Offline mixer for the preview videos (dev tool only): plays the app's REAL sound files (src/assets/boxes/sfx/*.webm, decoded
// by ffmpeg) on the app's REAL cue plan (src/features/boxes/sfxPlan.ts), the way sound.ts schedules them in the browser
// (playback rate, cue gain, master gain, the charge faded out by riserStop, the tick throttled). renderWav() mixes offline.
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'

const SR = 48000
export function decodeSfx(dir, names) {
  const out = {}
  for (const n of names) {
    const p = spawnSync('/usr/bin/ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', join(dir, n + '.webm'), '-f', 'f32le', '-ac', '2', '-ar', String(SR), '-'], { maxBuffer: 1 << 28 })
    if (p.status !== 0) throw new Error('decode ' + n)
    out[n] = new Float32Array(p.stdout.buffer, p.stdout.byteOffset, p.stdout.length / 4)
  }
  return out
}
export class SfxMix {
  constructor(plan, bufs) { this.plan = plan; this.bufs = bufs; this.time = 0; this.voices = []; this.charge = null; this.lastTick = -1; this.peak = 0 }
  play(cues) {
    for (const c of cues) {
      const v = { name: c.name, start: this.time + c.at, gain: c.gain, rate: c.rate ?? 1, stop: Infinity }
      this.voices.push(v); if (c.name === 'charge') this.charge = v
    }
  }
  get sfx() {
    const P = this.plan.CUES, m = this
    return {
      idle: () => m.play(P.idle()), knock: (s) => m.play(P.knock(s)), riser: (l) => m.play(P.riser(l)), upgrade: () => m.play(P.upgrade()),
      release: () => m.play(P.release()), burst: (t, sig) => m.play(P.burst(t, sig)), reveal: (i, w, n) => m.play(P.reveal(i, w, n)),
      fanfare: (t) => m.play(P.fanfare(t)),
      rare: () => m.play(P.rare ? P.rare() : P.reveal(0, 4, 1)),
      tick: (k = 0) => { if (m.time - m.lastTick < 0.07) return; m.lastTick = m.time; m.play(P.tick(k)) },
      riserStop: () => { if (m.charge) { m.charge.stop = m.time; m.charge = null } },
    }
  }
  renderWav(sec) {
    const n = Math.ceil(sec * SR), L = new Float32Array(n), R = new Float32Array(n), G = this.plan.MASTER_GAIN
    for (const v of this.voices) {
      const b = this.bufs[v.name], len = b.length / 2, i0 = Math.round(v.start * SR)
      for (let i = Math.max(0, i0); i < n; i++) {
        const t = (i - i0) / SR, pos = (i - i0) * v.rate, k = pos | 0
        if (k + 1 >= len) break
        let g = v.gain * G
        if (t + v.start > v.stop) { g *= Math.exp(-(t + v.start - v.stop) / 0.04); if (g < 1e-5) break }
        const f = pos - k
        L[i] += g * (b[2 * k] * (1 - f) + b[2 * k + 2] * f); R[i] += g * (b[2 * k + 1] * (1 - f) + b[2 * k + 3] * f)
      }
    }
    // the app's safety limiter only catches overlaps: a soft knee above -3 dBFS
    const th = Math.pow(10, -3 / 20), sh = (x) => { const a = Math.abs(x); return a <= th ? x : Math.sign(x) * (th + (1 - th) * Math.tanh((a - th) / (1 - th))) }
    const pcm = Buffer.alloc(44 + n * 4)
    for (let i = 0; i < n; i++) {
      const l = sh(L[i]), r = sh(R[i]); this.peak = Math.max(this.peak, Math.abs(l), Math.abs(r))
      pcm.writeInt16LE(Math.round(Math.max(-1, Math.min(1, l)) * 32767), 44 + i * 4); pcm.writeInt16LE(Math.round(Math.max(-1, Math.min(1, r)) * 32767), 46 + i * 4)
    }
    const hdr = (o, s) => pcm.write(s, o, 'ascii')
    hdr(0, 'RIFF'); pcm.writeUInt32LE(36 + n * 4, 4); hdr(8, 'WAVE'); hdr(12, 'fmt '); pcm.writeUInt32LE(16, 16); pcm.writeUInt16LE(1, 20); pcm.writeUInt16LE(2, 22)
    pcm.writeUInt32LE(SR, 24); pcm.writeUInt32LE(SR * 4, 28); pcm.writeUInt16LE(4, 32); pcm.writeUInt16LE(16, 34); hdr(36, 'data'); pcm.writeUInt32LE(n * 4, 40)
    return pcm
  }
}
