/**
 * The pictures behind the finished designs, drawn by us in code: nothing to download, nothing licensed, and each one is
 * composed for the size it is drawn in, so a status is not a cropped square. The page is always 1080 wide; heights that
 * the texts lean on are parts of H, so the texts and the picture meet in every size.
 */
type C = CanvasRenderingContext2D
type Draw = (c: C, H: number) => void
const W = 1080, TAU = Math.PI * 2

/** The same "random" every time: a design must not change between the preview and the flyer. */
const dice = (seed: number) => () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646 }
const fill = (c: C, color: string, draw: () => void) => { c.fillStyle = color; c.beginPath(); draw(); c.fill() }
const rect = (c: C, color: string, x: number, y: number, w: number, h: number) => { c.fillStyle = color; c.fillRect(x, y, w, h) }
const round = (c: C, color: string, x: number, y: number, w: number, h: number, r: number | number[]) => fill(c, color, () => c.roundRect(x, y, w, h, r))
const ball = (c: C, color: string, x: number, y: number, r: number) => fill(c, color, () => c.arc(x, y, r, 0, TAU))
const poly = (c: C, color: string, p: [number, number][]) => fill(c, color, () => { p.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.closePath() })
const at = (c: C, x: number, y: number, turn: number, draw: () => void) => { c.save(); c.translate(x, y); c.rotate(turn); draw(); c.restore() }
const lift = (c: C, blur: number, y: number, a: number, draw: () => void) => { const k = c.getTransform().a; c.save(); c.shadowColor = `rgba(20,10,40,${a})`; c.shadowBlur = blur * k; c.shadowOffsetY = y * k; draw(); c.restore() }
const glow = (c: C, x: number, y: number, r: number, rgb: string, a: number) => { const g = c.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, `rgba(${rgb},${a})`); g.addColorStop(1, `rgba(${rgb},0)`); c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2) }

/** A street at dusk: every lit window is somebody who did something. Roofs with water heaters, because that is how a street looks here. */
const city: Draw = (c, H) => {
  const g = c.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#1b1f5e'); g.addColorStop(0.62, '#4a3a9c'); g.addColorStop(0.86, '#e8708a'); c.fillStyle = g; c.fillRect(0, 0, W, H)
  const r = dice(11), ground = H * 0.925
  for (let i = 0; i < 26; i++) ball(c, 'rgba(255,255,255,.55)', r() * W, r() * H * 0.5, 1.5 + r() * 2)
  for (let x = -20; x < W; ) { const w = 90 + r() * 90; rect(c, '#53409f', x, H * (0.71 + r() * 0.06), w, H); x += w }
  const walls = ['#2a2468', '#352b7d', '#221d57']
  let i = 0
  for (let x = -30; x < W; i++) {
    const w = 168 + Math.round(r() * 60), top = H * (0.755 + [0.03, 0, 0.055, 0.015, 0.045, 0.005][i % 6]), cols = Math.floor((w - 24) / 46)
    rect(c, walls[i % 3], x, top, w, H - top)
    rect(c, '#17133f', x - 5, top - 9, w + 10, 10)
    if (i % 2 === 0) { round(c, '#f4f1ff', x + 26, top - 40, 58, 22, 11); poly(c, '#8fa0ea', [[x + 92, top - 9], [x + 146, top - 9], [x + 126, top - 40]]); rect(c, '#17133f', x + 40, top - 20, 5, 14); rect(c, '#17133f', x + 66, top - 20, 5, 14) }
    else { rect(c, '#17133f', x + w - 40, top - 54, 4, 48); rect(c, '#17133f', x + w - 58, top - 50, 40, 4); rect(c, '#17133f', x + w - 52, top - 38, 28, 4) }
    for (let y = top + 22; y < ground - 34; y += 54) for (let k = 0; k < cols; k++) {
      const wx = x + (w - cols * 46) / 2 + k * 46 + 8, on = r() < 0.74
      rect(c, on ? (r() < 0.7 ? '#ffd45c' : '#ffa94d') : '#1a1648', wx, y, 30, 34)
      if (on) { rect(c, 'rgba(80,30,20,.28)', wx + 14, y, 2.5, 34) }
    }
    x += w
  }
  for (const [x, s] of [[118, 1], [742, 0.86], [1010, 1.1]]) fill(c, '#0f2b3a', () => { c.moveTo(x, ground - 190 * s); c.bezierCurveTo(x + 40 * s, ground - 90 * s, x + 32 * s, ground, x, ground + 6); c.bezierCurveTo(x - 32 * s, ground, x - 40 * s, ground - 90 * s, x, ground - 190 * s) })
  rect(c, '#110e33', 0, ground, W, H - ground)
}

/** One drop, and the circles it sends out. */
const ripple: Draw = (c, H) => {
  rect(c, '#1238c4', 0, 0, W, H)
  const x = 262, y = H * 0.775, R = Math.hypot(W, H)
  const tone = ['#1238c4', '#1541d6', '#1a4be6', '#2a5cf2', '#4a78fb', '#7a9dff', '#b2c7ff']
  for (let i = 0; i < 13; i++) { const r = R * 0.98 - i * (R * 0.98 - 110) / 13; ball(c, tone[Math.max(0, i - 6)], x, y, r); c.strokeStyle = 'rgba(255,255,255,.10)'; c.lineWidth = 3; c.stroke() }
  ball(c, '#ffffff', x, y, 108); ball(c, '#ff5d3a', x, y, 66)
}

/** Everything that was done today, on one long slip. */
const receipt: Draw = (c, H) => {
  rect(c, '#00a88f', 0, 0, W, H)
  c.save(); c.globalAlpha = 0.16; for (let y = -W; y < H + W; y += 92) at(c, W / 2, y, -0.42, () => rect(c, '#ffffff', -W, 0, W * 2, 34)); c.restore()
  const slip = (x: number, y: number, w: number, h: number) => { c.moveTo(x, y); for (let i = 0; i < w / 30; i++) { c.lineTo(x + i * 30 + 15, y - 16); c.lineTo(x + i * 30 + 30, y) } c.lineTo(x + w, y + h); for (let i = w / 30; i > 0; i--) { c.lineTo(x + i * 30 - 15, y + h + 16); c.lineTo(x + i * 30 - 30, y + h) } c.closePath() }
  at(c, W / 2, H / 2, 0.055, () => lift(c, 30, 14, 0.25, () => fill(c, '#d8efe9', () => slip(-390, -H * 0.44, 780, H * 0.88))))
  lift(c, 44, 18, 0.32, () => fill(c, '#ffffff', () => slip(150, H * 0.055, 780, H * 0.89)))
  c.strokeStyle = '#1c2b33'; c.lineWidth = 4; c.setLineDash([14, 12])
  for (const y of [0.31, 0.475]) { c.beginPath(); c.moveTo(205, H * y); c.lineTo(875, H * y); c.stroke() }
  c.setLineDash([])
  const r = dice(5); let x = 330
  while (x < 745) { const w = 3 + Math.floor(r() * 4) * 3; rect(c, '#1c2b33', x, H * 0.815, w, H * 0.05); x += w + 4 + Math.floor(r() * 3) * 3 }
}

/** A stamp carries a number in its corner. This one's worth is what was done. */
const stamp: Draw = (c, H) => {
  rect(c, '#263a8f', 0, 0, W, H)
  c.strokeStyle = 'rgba(255,255,255,.13)'; c.lineWidth = 9
  for (let i = 0; i < 9; i++) { c.beginPath(); for (let x = -20; x <= W + 20; x += 20) c.lineTo(x, H * 0.05 + i * H * 0.125 + Math.sin(x / 62) * 16); c.stroke() }
  const x = 108, y = H * 0.075, w = 864, h = H * 0.79, n = 18, m = Math.round(h / (w / n)), R = 15
  lift(c, 40, 16, 0.35, () => rect(c, '#fffdf6', x, y, w, h))
  c.save(); c.beginPath(); c.rect(x - 20, y - 20, w + 40, h + 40); c.clip()
  for (let i = 0; i <= n; i++) for (const yy of [y, y + h]) ball(c, '#263a8f', x + (i * w) / n, yy, R)
  for (let i = 0; i <= m; i++) for (const xx of [x, x + w]) ball(c, '#263a8f', xx, y + (i * h) / m, R)
  c.restore()
  const px = x + 48, py = y + 48, pw = w - 96, ph = h - 48 - H * 0.085
  c.save(); c.beginPath(); c.rect(px, py, pw, ph); c.clip()
  rect(c, '#ffc53d', px, py, pw, ph)
  const sy = py + ph * 0.74
  for (let i = 0; i < 24; i++) at(c, px + 190, sy, (i * TAU) / 24, () => poly(c, '#ffd469', [[0, 0], [W, -62], [W, 62]]))
  ball(c, '#ff5a36', px + 190, sy, 118)
  const hill = (color: string, k: number, a: number, f: number) => fill(c, color, () => { c.moveTo(px, py + ph); for (let q = 0; q <= pw; q += 8) c.lineTo(px + q, py + ph * k + Math.sin(q / 190 + f) * a); c.lineTo(px + pw, py + ph) })
  hill('#1f9d78', 0.735, 34, 2.2); hill('#127a5f', 0.8, 26, 4.1); hill('#0b5a4a', 0.87, 20, 0.6)
  for (const [q, s] of [[585, 1.1], [650, 0.8], [520, 0.7]]) { rect(c, '#083b32', px + q - 4, py + ph * 0.75, 8, 60); ball(c, '#0b5a4a', px + q, py + ph * 0.74 - 20 * s, 46 * s) }
  c.restore()
}

/** Tiles that make one floor. */
const tiles: Draw = (c, H) => {
  rect(c, '#ffffff', 0, 0, W, H)
  const s = W / 6, rows = Math.round((H * 0.5) / s), t = (H * 0.5) / rows, r = dice(29)
  const pal = ['#10309c', '#ff4f38', '#ffc42e', '#8ad3ea', '#0d8f6b', '#f7b9cf']
  for (let y = 0; y < rows; y++) for (let x = 0; x < 6; x++) {
    const a = pal[Math.floor(r() * 6)]; let b = pal[Math.floor(r() * 6)]; if (a === b) b = '#ffffff'
    c.save(); c.translate(x * s, y * t); c.scale(s, t); c.beginPath(); c.rect(0, 0, 1.004, 1.004); c.clip(); rect(c, a, 0, 0, 1.01, 1.01)
    c.translate(0.5, 0.5); c.rotate((Math.floor(r() * 4) * TAU) / 4); c.translate(-0.5, -0.5)
    const k = Math.floor(r() * 5)
    if (k === 0) fill(c, b, () => { c.moveTo(0, 0); c.arc(0, 0, 1, 0, TAU / 4) })
    else if (k === 1) { ball(c, b, 0.5, 0, 0.5); ball(c, b, 0.5, 1, 0.5) }
    else if (k === 2) poly(c, b, [[0, 0], [1, 0], [0, 1]])
    else if (k === 3) { ball(c, b, 0.5, 0.5, 0.4); ball(c, a, 0.5, 0.5, 0.18) }
    else { fill(c, b, () => { c.moveTo(0, 0); c.arc(0, 0, 1, 0, TAU / 4) }); fill(c, a, () => { c.moveTo(0, 0); c.arc(0, 0, 0.64, 0, TAU / 4) }); fill(c, b, () => { c.moveTo(0, 0); c.arc(0, 0, 0.3, 0, TAU / 4) }) }
    c.restore()
  }
}

/** Sunrise: the first day. */
const rays: Draw = (c, H) => {
  rect(c, '#ff4a2b', 0, 0, W, H)
  const R = 500, y = H * 0.44 + R
  for (let i = 0; i < 28; i++) at(c, W / 2, y, (i * TAU) / 28, () => poly(c, '#ff6a3a', [[0, 0], [2400, -150], [2400, 150]]))
  ball(c, '#ff8a3c', W / 2, y, R + 66); ball(c, '#ffb02e', W / 2, y, R + 30); ball(c, '#ffd23f', W / 2, y, R)
}

/** Sheets of cut paper, one inside the other. */
const paper: Draw = (c, H) => {
  rect(c, '#2b1a78', 0, 0, W, H)
  const tone = ['#4727b8', '#7a35d8', '#d63fb0', '#ff6a86', '#ffa566', '#fff6e6']
  tone.forEach((color, i) => {
    const k = 1.17 - i * 0.075, rx = (W / 2) * k, ry = (H / 2) * k
    lift(c, 34, 12, 0.36, () => fill(c, color, () => {
      for (let q = 0; q <= 160; q++) {
        const a = (q / 160) * TAU, wob = 1 + 0.045 * Math.sin(a * 5 + i * 0.9) + 0.03 * Math.sin(a * 3 - i * 1.3)
        const e = 0.62, x = Math.sign(Math.cos(a)) * Math.abs(Math.cos(a)) ** e * rx * wob, y = Math.sign(Math.sin(a)) * Math.abs(Math.sin(a)) ** e * ry * wob
        c.lineTo(W / 2 + x, H / 2 + y)
      }
    }))
  })
}

/** A gate of arches in fine gold lines. */
const arch: Draw = (c, H) => {
  const g = c.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#0d3d38'); g.addColorStop(1, '#072523'); c.fillStyle = g; c.fillRect(0, 0, W, H)
  const door = (inset: number) => { const w = W - inset * 2, r = w / 2, top = H * 0.045 + (inset - 60) * 0.9; c.beginPath(); c.moveTo(inset, H + 10); c.lineTo(inset, top + r); c.bezierCurveTo(inset, top + r * 0.42, W / 2 - r * 0.42, top + r * 0.12, W / 2, top); c.bezierCurveTo(W / 2 + r * 0.42, top + r * 0.12, W - inset, top + r * 0.42, W - inset, top + r); c.lineTo(W - inset, H + 10) }
  const gold = c.createLinearGradient(0, 0, W, H); gold.addColorStop(0, '#f7e3a4'); gold.addColorStop(0.5, '#c99a3f'); gold.addColorStop(1, '#f2d98c')
  c.fillStyle = '#0a302c'; door(60); c.fill(); c.fillStyle = '#0f4a43'; door(122); c.fill(); c.fillStyle = '#0a2f2b'; door(150); c.fill()
  c.strokeStyle = gold
  for (const [i, w] of [[60, 5], [76, 2], [122, 2], [150, 5]]) { c.lineWidth = w; door(i); c.stroke() }
  // Beads between the two gates, set along the uprights.
  for (let y = H * 0.56; y < H; y += 46) for (const x of [99, W - 99]) { c.fillStyle = gold; c.beginPath(); c.moveTo(x, y - 13); c.lineTo(x + 9, y); c.lineTo(x, y + 13); c.lineTo(x - 9, y); c.fill() }
  // Two pomegranate sprays in the corners the arch leaves open.
  for (const s of [1, -1]) { c.save(); c.translate(W / 2 + s * (W / 2), 0); c.scale(-s, 1); c.strokeStyle = gold; c.lineWidth = 3
    c.beginPath(); c.moveTo(20, 230); c.bezierCurveTo(40, 130, 100, 60, 220, 34); c.stroke()
    for (const [x, y, t] of [[34, 176, -0.5], [62, 122, -0.2], [104, 82, 0.2], [158, 52, 0.5]]) for (const q of [-1, 1]) at(c, x, y, t + q * 0.9 - 0.7, () => { c.fillStyle = gold; c.beginPath(); c.ellipse(24, 0, 22, 8, 0, 0, TAU); c.fill() })
    c.restore() }
}

/** Eight and the one that lights them, as wide as the page. */
const candles: Draw = (c, H) => {
  const g = c.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#1a1446'); g.addColorStop(0.7, '#3a1f6b'); g.addColorStop(1, '#7a2d6a'); c.fillStyle = g; c.fillRect(0, 0, W, H)
  const step = W / 9.4, wax = ['#ff6b57', '#ffb23e', '#36c2b4', '#f45d9c', '#fff3dc', '#f45d9c', '#36c2b4', '#ffb23e', '#ff6b57']
  for (let i = 0; i < 9; i++) {
    const x = W / 2 + (i - 4) * step, top = H * (i === 4 ? 0.725 : 0.79), w = i === 4 ? 66 : 58
    glow(c, x, top - 48, 190, '255,178,70', 0.42)
    round(c, wax[i], x - w / 2, top, w, H - top, [10, 10, 0, 0])
    c.fillStyle = 'rgba(255,255,255,.22)'; c.fillRect(x - w / 2 + 8, top + 14, 8, H - top)
    c.fillStyle = 'rgba(20,10,50,.16)'; c.fillRect(x + w / 2 - 14, top, 14, H - top)
    rect(c, '#2a1740', x - 2.5, top - 16, 5, 18)
    const flame = (color: string, s: number) => fill(c, color, () => { const b = top - 10; c.moveTo(x, b - 84 * s); c.bezierCurveTo(x + 34 * s, b - 38 * s, x + 26 * s, b, x, b); c.bezierCurveTo(x - 26 * s, b, x - 34 * s, b - 38 * s, x, b - 84 * s) })
    flame('#ff9a2e', 1); flame('#ffd45c', 0.72); flame('#fffbe6', 0.4)
  }
  rect(c, '#150f38', 0, H * 0.925, W, H)
}

/** Half a pomegranate, full of seeds. */
const pomegranate: Draw = (c, H) => {
  rect(c, '#ffc9b8', 0, 0, W, H)
  const x = 270, y = H * 0.9, R = 372, r = dice(17)
  at(c, x + 150, y - R + 26, 0.36, () => { for (const [q, t] of [[-58, -0.42], [0, 0], [58, 0.42]]) at(c, q, 0, t, () => poly(c, '#9c0f30', [[-40, 40], [0, -96], [40, 40]])) })
  ball(c, '#c41f3f', x, y, R); ball(c, '#9c0f30', x - 26, y + 26, R - 24); ball(c, '#ffe3cf', x, y, R - 40)
  const seat = [0, 1, 2, 3, 4, 5].map((k) => (k * TAU) / 6 + 0.35)
  c.save(); c.beginPath(); c.arc(x, y, R - 62, 0, TAU); c.clip()
  for (const a of seat) for (let d = 96; d < R - 40; d += 58) { const n = Math.max(1, Math.round((d * (TAU / 6 - 0.16)) / 58)); for (let k = 0; k < n; k++) { const q = a + 0.08 + ((k + 0.5) * (TAU / 6 - 0.16)) / n, sx = x + Math.cos(q) * d, sy = y + Math.sin(q) * d
    at(c, sx, sy, q, () => { const tone = ['#e0173f', '#f03a58', '#c80f36'][Math.floor(r() * 3)]; fill(c, tone, () => { c.moveTo(-28, 0); c.bezierCurveTo(-10, -30, 28, -28, 28, 0); c.bezierCurveTo(28, 28, -10, 30, -28, 0) }); c.fillStyle = 'rgba(255,255,255,.6)'; c.beginPath(); c.ellipse(9, -9, 7, 4, 0.4, 0, TAU); c.fill() }) } }
  c.restore()
  // One branch comes in from the corner, above.
  at(c, -34, -8, 0.06, () => { c.strokeStyle = '#1f6b4c'; c.lineWidth = 9; c.beginPath(); c.moveTo(-10, H * 0.02); c.bezierCurveTo(70, H * 0.05, 110, H * 0.1, 128, H * 0.19); c.stroke(); for (const [lx, ly, t] of [[40, 0.035, -0.5], [84, 0.075, 1.5], [104, 0.1, -0.1], [122, 0.155, 1.9], [128, 0.19, 0.9]]) at(c, lx, H * ly, t, () => fill(c, '#2f8f66', () => { c.moveTo(0, 0); c.quadraticCurveTo(50, -34, 104, 0); c.quadraticCurveTo(50, 34, 0, 0) })) })
}

/** Rain, and everybody out in it anyway. */
const umbrellas: Draw = (c, H) => {
  rect(c, '#14506b', 0, 0, W, H)
  const r = dice(23); c.lineCap = 'round'
  for (let i = 0; i < 120 * (H / W); i++) { const x = r() * (W + 200) - 60, y = r() * H * 0.86, l = 26 + r() * 44; c.strokeStyle = `rgba(150,215,235,${0.1 + r() * 0.16})`; c.lineWidth = 4; c.beginPath(); c.moveTo(x, y); c.lineTo(x - l * 0.32, y + l); c.stroke() }
  const pal: [string, string][] = [['#ff5a47', '#d63c30'], ['#ffc53d', '#e39f16'], ['#f58ab4', '#d9608f'], ['#38c6ad', '#1f9c88'], ['#f7f3ea', '#d8d0c0'], ['#8f7bff', '#6d57e0']]
  const one = (x: number, y: number, R: number, n: number, t: number) => at(c, x, y, t, () => lift(c, 24, 8, 0.28, () => {
    const [a, b] = pal[n % 6], e = R * 0.8
    rect(c, '#0c2f40', -4, -e - 26, 8, 40)
    fill(c, a, () => { c.moveTo(-R, 0); c.bezierCurveTo(-R, -e * 1.2, R, -e * 1.2, R, 0); for (let k = 3; k >= 0; k--) c.quadraticCurveTo(-R + (k + 0.5) * (R / 2), -R * 0.17, -R + k * (R / 2), 0) })
    c.shadowColor = 'transparent'
    for (const [p, q] of [[-R, -R / 2], [0, R / 2]]) fill(c, b, () => { c.moveTo(p, 0); c.quadraticCurveTo((p + q) / 2, -R * 0.17, q, 0); c.quadraticCurveTo(q * 0.86, -e * 0.62, 0, -e * 0.9); c.quadraticCurveTo(p * 0.9, -e * 0.86, p, 0) })
  }))
  ;[[90, 0.85, 150, 3, -0.08], [350, 0.835, 160, 0, 0.05], [640, 0.845, 150, 5, -0.04], [920, 0.83, 170, 1, 0.07], [220, 0.92, 170, 4, 0.04], [520, 0.915, 180, 2, -0.05], [820, 0.925, 175, 3, 0.05], [1060, 0.93, 150, 0, -0.06], [40, 1, 170, 1, 0.05], [370, 1.005, 185, 5, -0.03], [690, 1.005, 185, 0, 0.04], [990, 1.01, 180, 4, -0.04]].forEach(([x, y, R, n, t]) => one(x, H * y, R, n, t))
}

/** A letter on its way out of the envelope. */
const letter: Draw = (c, H) => {
  rect(c, '#ffb8c6', 0, 0, W, H)
  c.fillStyle = 'rgba(255,255,255,.35)'; for (let y = 36, k = 0; y < H; y += 60, k++) for (let x = k % 2 ? 66 : 30; x < W; x += 72) { c.beginPath(); c.arc(x, y, 5, 0, TAU); c.fill() }
  const top = H * 0.6, L = 80, R = W - 80
  lift(c, 40, 14, 0.25, () => poly(c, '#a81b3c', [[L, top], [R, top], [R, H], [L, H]]))
  poly(c, '#c92a4c', [[L, top], [W / 2, top - H * 0.17], [R, top]])
  lift(c, 30, 6, 0.24, () => round(c, '#ffffff', 138, H * 0.06, W - 276, H * 0.8, 10))
  c.strokeStyle = '#ffd5dd'; c.lineWidth = 3; c.strokeRect(162, H * 0.06 + 24, W - 324, H)
  lift(c, 26, -5, 0.22, () => { poly(c, '#e23c5e', [[L, top + 8], [W / 2 + 10, H * 0.86], [L, H + 40]]); poly(c, '#e23c5e', [[R, top + 8], [W / 2 - 10, H * 0.86], [R, H + 40]]) })
  lift(c, 26, -6, 0.26, () => poly(c, '#f04e6e', [[L, H + 30], [W / 2 - 60, H * 0.835], [W / 2 + 60, H * 0.835], [R, H + 30]]))
}

/** The last minutes: a clock that is almost there. */
const clock: Draw = (c, H) => {
  rect(c, '#ffd90f', 0, 0, W, H)
  const x = 236, y = H * 0.79, R = 410
  ball(c, '#17171c', x, y, R); ball(c, '#ffffff', x, y, R - 46)
  fill(c, '#ff3d2e', () => { c.moveTo(x, y); c.arc(x, y, R - 46, -TAU / 4 - 0.62, -TAU / 4); c.closePath() })
  for (let i = 0; i < 60; i++) at(c, x, y, (i * TAU) / 60, () => rect(c, '#17171c', i % 5 ? -2.5 : -7, -(R - 62), i % 5 ? 5 : 14, i % 5 ? 20 : 48))
  at(c, x, y, -0.62, () => round(c, '#17171c', -9, -(R - 116), 18, R - 60, 9)); at(c, x, y, -0.09, () => round(c, '#17171c', -14, -208, 28, 250, 14))
  ball(c, '#17171c', x, y, 30); ball(c, '#ffd90f', x, y, 11)
}

/** The track from above, and the number a runner wears. */
const track: Draw = (c, H) => {
  rect(c, '#1f8a5b', 0, 0, W, H)
  rect(c, '#1b7d52', 0, 0, W, H); c.fillStyle = '#23935f'; for (let i = -2; i < 12; i++) at(c, i * 190, 0, 0.5, () => c.fillRect(0, -400, 95, H * 2 + 400))
  at(c, W / 2, H * 0.535, -0.0698, () => { const top = -H * 0.262, h = (H * 0.524) / 6; for (let i = 0; i < 6; i++) rect(c, i % 2 ? '#d9482f' : '#e2553c', -W, top + i * h, W * 2, h + 1); for (let i = 0; i <= 6; i++) rect(c, '#ffffff', -W, top + i * h - 4, W * 2, 8) })
  at(c, W * 0.5, H * 0.535, -0.0698, () => {
    lift(c, 44, 20, 0.36, () => round(c, '#ffffff', -430, -H * 0.205, 860, H * 0.41, 16))
    round(c, '#14265e', -430, -H * 0.205, 860, H * 0.085, [16, 16, 0, 0])
    for (const sx of [-396, 396]) for (const sy of [-0.178, 0.178]) { ball(c, '#b9c0d4', sx, H * sy, 13); ball(c, '#6d7690', sx, H * sy, 6) }
  })
}

/** Paper thrown in the air. */
const confetti: Draw = (c, H) => {
  rect(c, '#3f1fd1', 0, 0, W, H)
  const r = dice(41), pal = ['#ffce2e', '#ff5470', '#2fd3b5', '#ffffff', '#ff934f', '#8fb4ff']
  for (const s of [0, 1]) for (let i = 0; i < 5; i++) { const x0 = s ? W + 20 : -20, d = s ? -1 : 1; c.strokeStyle = pal[(i + s * 2) % 6]; c.lineWidth = 17; c.lineCap = 'round'; c.beginPath(); for (let q = 0; q <= 60; q++) { const t = q / 60, a = -0.5 - i * 0.24; c.lineTo(x0 + d * Math.cos(a) * t * (330 - i * 26) + Math.sin(t * 11 + i) * 26 * t, H * 1.01 + Math.sin(a) * t * H * (0.42 + i * 0.045) + Math.cos(t * 11 + i) * 24 * t) } c.stroke() }
  for (let i = 0; i < 210; i++) {
    const x = r() * W, y = r() * H, mid = y / H > 0.13 && Math.abs(x / W - 0.5) < (y / H < 0.8 ? 0.43 : 0.3)
    if (mid) continue
    at(c, x, y, r() * TAU, () => { const s = 9 + r() * 15, p = pal[Math.floor(r() * 6)]; const k = Math.floor(r() * 4); if (k === 0) ball(c, p, 0, 0, s * 0.7); else if (k === 1) rect(c, p, -s, -s * 0.4, s * 2, s * 0.8); else if (k === 2) poly(c, p, [[0, -s], [s, s], [-s, s]]); else { c.strokeStyle = p; c.lineWidth = 6; c.beginPath(); c.arc(0, 0, s, 0, 2.6); c.stroke() } })
  }
}

/** A jar that fills up, one marble for one deed. */
const jar: Draw = (c, H) => {
  rect(c, '#c4f1df', 0, 0, W, H); rect(c, '#8fdcc0', 0, H * 0.9, W, H)
  const x = 62, w = 410, top = H * 0.3, bot = H * 0.945, r = dice(7), pal = ['#ff4f58', '#ffb400', '#2b59ff', '#ff8fbd', '#00a17c', '#ff7a2f', '#7a4dff']
  c.fillStyle = 'rgba(10,80,60,.18)'; c.beginPath(); c.ellipse(x + w / 2 + 14, bot, w * 0.56, 22, 0, 0, TAU); c.fill()
  round(c, 'rgba(255,255,255,.62)', x, top, w, bot - top, [70, 70, 58, 58])
  c.save(); c.beginPath(); c.roundRect(x + 14, top, w - 28, bot - top - 14, [60, 60, 46, 46]); c.clip()
  const d = 76.4; let row = 0
  for (let y = bot - 14 - d / 2; y > top + (bot - top) * 0.2; y -= d * 0.87, row++) for (let q = 0; q < (row % 2 ? 4 : 5); q++) {
    const mx = x + 14 + d / 2 + q * d + (row % 2 ? d / 2 : 0), wob = (r() - 0.5) * 6, up = y - d * 0.87 <= top + (bot - top) * 0.2 && q % 3 === 2
    if (up) continue
    ball(c, pal[Math.floor(r() * 7)], mx + wob, y, d / 2); c.fillStyle = 'rgba(20,10,60,.16)'; c.beginPath(); c.arc(mx + wob, y, d / 2, 0.2, 2.6); c.fill(); c.fillStyle = 'rgba(255,255,255,.75)'; c.beginPath(); c.ellipse(mx + wob - 12, y - 15, 10, 6, -0.7, 0, TAU); c.fill()
  }
  c.restore()
  c.strokeStyle = '#ffffff'; c.lineWidth = 9; c.beginPath(); c.roundRect(x, top, w, bot - top, [70, 70, 58, 58]); c.stroke()
  round(c, 'rgba(255,255,255,.7)', x + 30, top + 70, 16, (bot - top) * 0.5, 8)
  round(c, '#ffffff', x + 36, top - 34, w - 72, 44, 14); c.strokeStyle = '#0a6b51'; c.lineWidth = 0
  // The one about to fall in.
  ball(c, '#ff4f58', x + w / 2, top - 128, 38); c.fillStyle = 'rgba(255,255,255,.75)'; c.beginPath(); c.ellipse(x + w / 2 - 12, top - 143, 10, 6, -0.7, 0, TAU); c.fill()
  c.strokeStyle = '#0a6b51'; c.lineWidth = 6; c.lineCap = 'round'; for (const q of [-26, 0, 26]) { c.beginPath(); c.moveTo(x + w / 2 + q, top - 190 - (q ? 0 : 14)); c.lineTo(x + w / 2 + q, top - 222 - (q ? 0 : 20)); c.stroke() }
}

const DRAW = { city, ripple, receipt, stamp, tiles, rays, paper, arch, candles, pomegranate, umbrellas, letter, clock, track, confetti, jar } satisfies Record<string, Draw>
export type ArtName = keyof typeof DRAW
export const isArt = (s: string): s is ArtName => s in DRAW

const kept = new Map<string, HTMLCanvasElement | null>()
/** The picture at a width, for a flyer `ratio` times as tall as it is wide. Null where nothing can be drawn. */
export function drawArt(name: ArtName, ratio: number, width: number): HTMLCanvasElement | null {
  const key = `${name}:${ratio.toFixed(3)}:${width}`
  if (kept.has(key)) return kept.get(key)!
  const cv = document.createElement('canvas'), c = cv.getContext('2d')
  if (!c) return null
  cv.width = width; cv.height = Math.round(width * ratio)
  c.scale(width / W, width / W)
  DRAW[name](c, W * ratio)
  if (kept.size > 60) kept.delete(kept.keys().next().value!)
  kept.set(key, cv)
  return cv
}
/** The same picture as an image a flyer can hold. */
export function artData(name: ArtName, ratio: number): string | null {
  try {
    const cv = drawArt(name, ratio, W), webp = cv?.toDataURL('image/webp', 0.9)
    return webp?.startsWith('data:image/webp') ? webp : cv?.toDataURL('image/jpeg', 0.88) ?? null
  } catch { return null }
}
