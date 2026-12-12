# p2-boxsound: box sounds and the hero box look

Branch `claude/ws-boxsound`. All output below is from real runs in this worktree (2026-12-12).

## Sound
Generator: `python3 scripts/boxes-sfx.py --evidence backend/unified/evidence/unified/p2_boxsound_sfx --reel …/sfx-reel.m4a`
(numpy/scipy, deterministic seeds; original synthesis only: no samples, no generation service). Key: D major pentatonic.
Voices: soft sine/FM bells (attack >= 5 ms, exponential decays, partials above 9 kHz dropped, every note faded at its end),
a wooden tap, a velvet low thump (falling sine + low-passed noise), low-passed noise for air (4th-order, moving cutoff),
quiet high bell clusters for sparkle, a generated stereo room IR (RT60 0.85 s). Master per sound: 35 Hz high-pass (no DC),
11 kHz roll-off, tail trimmed at -60 dB, 3 ms / 40 ms cosine fades to exactly zero, relative levels by K-weighted momentary
loudness, one offset so the loudest sits at -18 LUFS short-term, peak cap -1.2 dBFS.
Output: `SFX_OK 225.2 KB` (Opus 32 kb/s WebM + AAC 48 kb/s M4A, 24 files).

Metrics (decoded/measured by the script; spectrograms + waveforms of the decoded Opus: `p2_boxsound_sfx/sfx-*.png`):

| sound | dur s | peak dBFS | momentary LUFS | short-term LUFS | >8 kHz % | mono loss dB | first/last sample | webm KB | m4a KB |
|---|---|---|---|---|---|---|---|---|---|
| idle | 0.767 | -16.39 | -28.06 | -36.81 | 0.0 | -0.12 | 1.8e-05 / 3.4e-08 | 3.2 | 5.5 |
| tap | 0.757 | -7.03 | -19.06 | -27.81 | 0.0 | -0.02 | 0.00076 / 3.6e-08 | 3.5 | 5.5 |
| charge | 2.013 | -9.27 | -18.06 | -24.99 | 0.0 | -0.2 | 9.8e-06 / 5.4e-08 | 10.1 | 13.1 |
| release | 0.838 | -6.82 | -19.06 | -27.8 | 0.0 | -0.06 | 0.00097 / 5.8e-08 | 4.4 | 5.9 |
| burst | 2.153 | -2.94 | -12.06 | -19.34 | 0.0 | -0.42 | 0.0002 / 8.9e-08 | 10.5 | 13.7 |
| rise | 1.187 | -9.18 | -18.06 | -26.4 | 0.421 | -0.37 | 6.5e-08 / 6.9e-08 | 5.9 | 8.1 |
| reveal1 | 1.658 | -11.47 | -16.06 | -23.7 | 0.0 | -0.08 | 8.1e-05 / 4.4e-08 | 10.6 | 10.8 |
| reveal2 | 2.074 | -7.02 | -14.56 | -21.07 | 0.0 | -0.21 | 5.8e-05 / 9.1e-08 | 13.9 | 13.2 |
| reveal3 | 2.659 | -6.19 | -13.06 | -18.71 | 0.0 | -0.25 | 5.6e-05 / 6e-08 | 14.8 | 17.0 |
| sparkle | 1.447 | -16.9 | -21.06 | -28.15 | 0.002 | -0.52 | 2.9e-05 / 1.4e-08 | 9.9 | 9.3 |
| summary | 2.563 | -4.94 | -13.06 | -18.0 | 0.0 | -0.28 | 0.00011 / 8.8e-08 | 13.9 | 16.4 |
| tick | 0.463 | -10.17 | -26.06 | -34.81 | 0.0 | -0.0 | 0.00011 / 6.6e-08 | 2.1 | 3.7 |

Listen-check without ears: every spectrogram was read; the first render showed broadband clicks where cut notes ended
(tap 0.4 s, charge, burst, reveal3, summary); fixed with per-note end fades, re-rendered, the lines are gone.
No sound exceeds -2 dBFS peak; energy above 8 kHz <= 0.42 % (rise: airy whoosh) and ~0 elsewhere; mono sum loses <= 0.5 dB.
The opening video's soundtrack (real files on the real cue plan, scripts/lib/sfx-mix.mjs): ffmpeg ebur128
`I: -17.7 LUFS`, max short-term `-16.5 LUFS`, `Peak: -4.0 dBFS`.

App: `src/features/boxes/sfxPlan.ts` (which file when: tap climbs D-E-F#, charge from the first knock, release at the wind-up,
burst + sparkle + rise, reveal1/2/3 by reward size, tick, summary), `src/features/boxes/sound.ts` (decoded AudioBuffers, one
master gain + safety limiter; nothing created or fetched before a gesture (`armAudio`); files load lazily on the first armed
unmuted call, Opus where `canPlayType` says so, M4A otherwise and on decode failure; mute remembered, default OFF;
reduced motion: only tap/reveal/summary at 0.55 gain; the rare idle rattle only after a gesture). The old oscillator code
(sound.ts synthesis, scripts/lib/mini-webaudio.mjs) is removed.

## Look (hero box)
Frames rendered with `node scripts/boxes-render.mjs hero --frames …` and read twice (before: purple room, busy icon
pattern, white-out burst, game-skin navy/turquoise card; after: see `p2_boxsound_sfx/hero-open-v2-frames.png`, taken from the
final mp4). Changes: one palette module (`palette.ts`, tokens + the chest's two colours; a test checks it against tokens.css),
room = ink-deep warmed by the chest violet, icon pattern at 35 %, softer halo/rays/light column, flash <= 0.4 and tinted,
fewer and smaller particles, a tight contact shadow + wide occlusion, a seam with a near-white core, a lid that swings on an
arc over its hinge, the gem fading sooner, reward cards as GiveMitz cards (white, 16 px radius, hairline, soft shadow, Polin,
ink/spark-ink/muted, flat spark-soft emblem), flat summary medallions. Page: kit `Btn`/`IconBtn` (lucide icons) for close,
sound, haptics, skip, open, next, done, copy, mission; boxes.css opener rules on tokens (a test forbids raw colours there).

## Videos (owner)
`node scripts/boxes-render.mjs hero --video --out /mnt/project-files/givemitz/boxes-hero`
- hero-open-v2.mp4: h264 720x1280 60 fps + AAC, 13.7 s (idle, tap, opening, 3 rewards, summary)
- hero-idle-loop-v2.mp4: 720x1280 60 fps, 6.0 s; `loop check: frame 0 vs frame 360: max channel diff 0`
- sfx-reel.m4a: all 12 sounds in order (idle, tap, charge, release, burst, rise, reveal1-3, sparkle, summary, tick)
The page layer in the videos is the render script's approximation of the HTML (labelled so in the script).

## Checks (this worktree)
- `npx tsc -b`: exit 0
- `npm run build`, `npm run build:public`, `npm run build:staging`: exit 0 (the sfx files are in every dist; files < 4 KB are inlined)
- `cd backend/unified && node --test tests/*.test.mjs`: exit 0
- `npm test`: the machine was shared with other workers (load average 6-7 on 4 cores); fixed-time waits in three opener
  tests (two boxes tests, one glue test) missed under that load, in turn, while each file passed alone. The two boxes tests now
  wait for the first card instead of a fixed time. Full suite with less parallelism: `npx vitest run --maxWorkers=2`:
  `Test Files 59 passed (59)`, `Tests 566 passed (566)`.
