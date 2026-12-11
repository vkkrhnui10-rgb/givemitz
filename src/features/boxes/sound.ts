/**
 * Original box sounds, synthesised with the Web Audio API (no audio files): a rising charge, a soft burst, sparkles and a
 * short reveal chime. Quiet by design (minors, classrooms). The mute choice is remembered on this device.
 */
const MUTE_KEY = 'gm:boxes:mute'
export const isMuted = (): boolean => { try { return localStorage.getItem(MUTE_KEY) === '1' } catch { return false } }
export const setMuted = (v: boolean) => { try { localStorage.setItem(MUTE_KEY, v ? '1' : '0') } catch { /* ignore */ } }

type Ctx = AudioContext
let ctx: Ctx | null = null
function audio(): Ctx | null {
  if (isMuted()) return null
  const A = (globalThis as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }).AudioContext ?? (globalThis as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!A) return null
  try { ctx ??= new A(); if (ctx.state === 'suspended') void ctx.resume(); return ctx } catch { return null }
}
function env(c: Ctx, g: GainNode, at: number, peak: number, attack: number, decay: number) {
  g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(peak, at + attack); g.gain.exponentialRampToValueAtTime(0.0001, at + attack + decay)
  void c
}
function tone(c: Ctx, freq: number, at: number, dur: number, type: OscillatorType, peak: number, glideTo?: number) {
  const o = c.createOscillator(), g = c.createGain()
  o.type = type; o.frequency.setValueAtTime(freq, at); if (glideTo) o.frequency.exponentialRampToValueAtTime(glideTo, at + dur)
  env(c, g, at, peak, 0.008, dur); o.connect(g).connect(c.destination); o.start(at); o.stop(at + dur + 0.05)
}
function noise(c: Ctx, at: number, dur: number, peak: number, from: number, to: number, q = 1) {
  const len = Math.ceil(c.sampleRate * dur), buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0)
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1
  const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain()
  s.buffer = buf; f.type = 'bandpass'; f.Q.value = q; f.frequency.setValueAtTime(from, at); f.frequency.exponentialRampToValueAtTime(to, at + dur)
  env(c, g, at, peak, 0.01, dur); s.connect(f).connect(g).connect(c.destination); s.start(at); s.stop(at + dur + 0.05)
}

let riserNode: { o: OscillatorNode; g: GainNode } | null = null
let lastTick = 0
/** Layered to the opening phases: knock per tap (rising), a riser while it charges, upgrade, burst (bigger per tier), reveal chime, count ticks, fanfare. */
export const sfx = {
  /** a soft wooden knock + rattle for each charge step; higher each step */
  knock(step: number) { const c = audio(); if (!c) return; const t = c.currentTime; tone(c, 180 + step * 70, t, 0.09, 'triangle', 0.18, 120 + step * 40); noise(c, t, 0.08, 0.06, 1800 + step * 500, 900, 2) },
  /** a quiet rising hum under the charge; `level` 1..3 lifts its pitch; stopped by the burst */
  riser(level: number) {
    const c = audio(); if (!c) return; const t = c.currentTime
    if (!riserNode) { const o = c.createOscillator(), g = c.createGain(); o.type = 'sawtooth'; o.frequency.setValueAtTime(110, t); g.gain.setValueAtTime(0.0001, t); const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 900; o.connect(f).connect(g).connect(c.destination); o.start(t); riserNode = { o, g } }
    riserNode.o.frequency.exponentialRampToValueAtTime(110 * Math.pow(1.5, level), t + 0.3)
    riserNode.g.gain.exponentialRampToValueAtTime(0.012 + level * 0.008, t + 0.12)
  },
  riserStop() { const n = riserNode; riserNode = null; if (!n || !ctx) return; const t = ctx.currentTime; try { n.g.gain.cancelScheduledValues(t); n.g.gain.setValueAtTime(Math.max(0.0001, n.g.gain.value), t); n.g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12); n.o.stop(t + 0.15) } catch { /* already stopped */ } },
  /** the good deed is bigger: a bright rising sweep */
  upgrade() { const c = audio(); if (!c) return; const t = c.currentTime; tone(c, 440, t, 0.32, 'triangle', 0.1, 1320); [880, 1108.7, 1318.5].forEach((f, i) => tone(c, f, t + 0.12 + i * 0.05, 0.4, 'sine', 0.05)) },
  /** the opening: a low thump, an airy whoosh and a bright shimmer; a chord on top for tier 3 and up */
  burst(tier = 2) {
    sfx.riserStop()
    const c = audio(); if (!c) return; const t = c.currentTime
    tone(c, 110, t, 0.35, 'sine', 0.3, 50); noise(c, t, 0.5, 0.12, 400, 5000, 0.7)
    ;[1318.5, 1760, 2093, 2637].forEach((f, i) => tone(c, f, t + 0.05 + i * 0.04, 0.6, 'sine', 0.05))
    if (tier >= 3) [523.25, 659.25, 783.99].forEach((f) => tone(c, f, t + 0.08, 0.9 + tier * 0.15, 'triangle', 0.045))
    if (tier >= 5) [1046.5, 1318.5, 1568].forEach((f, i) => tone(c, f, t + 0.3 + i * 0.07, 1.2, 'sine', 0.035))
  },
  /** reveal chime per reward card; `big` for points/prizes */
  reveal(i: number, big = false) { const c = audio(); if (!c) return; const t = c.currentTime; const base = [523.25, 659.25, 783.99, 1046.5, 1318.5][i % 5]; tone(c, base, t, 0.35, 'triangle', big ? 0.12 : 0.08); tone(c, base * 2, t + 0.02, 0.25, 'sine', 0.03) },
  /** a tiny tick while points count up (throttled) */
  tick() { const c = audio(); if (!c) return; const now = c.currentTime; if (now - lastTick < 0.055) return; lastTick = now; tone(c, 1900 + Math.random() * 300, now, 0.03, 'square', 0.012) },
  /** a short rising fanfare (three notes) when everything is shown */
  fanfare() { const c = audio(); if (!c) return; const t = c.currentTime; [392, 523.25, 659.25, 783.99].forEach((f, i) => { tone(c, f, t + i * 0.09, i === 3 ? 0.7 : 0.16, 'square', 0.035); tone(c, f, t + i * 0.09, i === 3 ? 0.8 : 0.2, 'triangle', 0.07) }) },
}
