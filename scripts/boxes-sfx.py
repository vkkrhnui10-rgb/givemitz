#!/usr/bin/env python3
"""
GiveMitz surprise-box sounds (ws-boxsound): original offline synthesis, no samples, no generation services.

One palette, one key (D major pentatonic: D E F# A B): soft sine/FM bells with natural exponential decays, a warm wooden
tap, a velvet low thump for the lid, low-passed noise for air and whooshes, quiet high bell clusters for sparkle, a short
synthetic room (generated impulse response). Every sound is mastered on its own (35 Hz high-pass, gentle top roll-off,
relative loudness by K-weighted momentary loudness, the loudest at about -18 LUFS short-term, peak <= -1 dBFS, cosine fades
to zero at both ends) and exported as Opus/WebM plus an AAC/M4A fallback (Safari) into src/assets/boxes/sfx/.

    python3 scripts/boxes-sfx.py                       # render, master, encode, print the metrics
    python3 scripts/boxes-sfx.py --evidence DIR        # also waveform + spectrogram PNGs and metrics.json
    python3 scripts/boxes-sfx.py --reel FILE.m4a       # also one listening reel of every sound

Deterministic: fixed seeds, so the same script gives the same sounds.
"""
import argparse, json, os, subprocess, sys, tempfile, wave
import numpy as np
from scipy import signal

SR = 48000
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
OUT = os.path.join(ROOT, 'src/assets/boxes/sfx')
FFMPEG = '/usr/bin/ffmpeg'

# ---------- the key: D major pentatonic ----------
def hz(name):
    names = {'C': -9, 'C#': -8, 'D': -7, 'D#': -6, 'E': -5, 'F': -4, 'F#': -3, 'G': -2, 'G#': -1, 'A': 0, 'A#': 1, 'B': 2}
    n, o = name[:-1], int(name[-1])
    return 440.0 * 2 ** ((names[n] + 12 * (o - 4)) / 12)

def silence(sec):
    return np.zeros((int(round(sec * SR)), 2))

def tt(n):
    return np.arange(n) / SR

def attack_env(n, att):
    """Raised-cosine attack of `att` seconds (>= 5 ms), then 1."""
    a = max(int(att * SR), int(0.005 * SR))
    e = np.ones(n)
    k = min(a, n)
    e[:k] = 0.5 - 0.5 * np.cos(np.pi * np.arange(k) / a)
    return e

def tail(n, sec=0.03):
    """A cosine fade over the last `sec` seconds of a note, so a note that is cut never clicks."""
    e = np.ones(n); r = min(int(sec * SR), n // 2)
    e[n - r:] = 0.5 + 0.5 * np.cos(np.pi * np.arange(r) / r)
    return e

def pan(mono, p):
    """Equal-power pan, p in [-1, 1] (kept small so the mono sum stays whole)."""
    th = (p + 1) * np.pi / 4
    return np.stack([mono * np.cos(th), mono * np.sin(th)], axis=1) * np.sqrt(2) / 2 * 1.0

def place(buf, snd, at):
    i = int(round(at * SR))
    need = i + len(snd)
    if need > len(buf):
        buf = np.concatenate([buf, np.zeros((need - len(buf), 2))])
    buf[i:need] += snd
    return buf

# ---------- voices ----------
def bell(f, dur, amp=1.0, decay=0.6, att=0.008, bright=1.0, fm=0.0, fm_ratio=3.5, fm_decay=0.12, p=0.0):
    """A soft bell: harmonic-ish partials with faster decays up high, an optional FM glow that fades fast."""
    n = int(dur * SR); t = tt(n)
    partials = [(1.0, 1.0, 1.0), (2.0, 0.22 * bright, 0.55), (3.0, 0.07 * bright, 0.35), (4.2, 0.035 * bright, 0.22), (5.4, 0.015 * bright, 0.15)]
    y = np.zeros(n)
    for ratio, a, dk in partials:
        fr = f * ratio
        if fr > 9000:  # nothing harsh up top
            continue
        idx = fm * np.exp(-t / fm_decay) if fm else 0.0
        ph = 2 * np.pi * fr * t + (idx * np.sin(2 * np.pi * fr * fm_ratio * t) if fm and ratio == 1.0 else 0.0)
        y += a * np.sin(ph) * np.exp(-t / (decay * dk))
    y *= attack_env(n, att) * tail(n, min(0.25, dur * 0.4)) * amp
    return pan(y, p)

def wood(f, dur=0.35, amp=1.0, decay=0.09, att=0.005, p=0.0, seed=1):
    """A soft wooden tap (marimba-like): fundamental, a short 3.9x partial, a breath of low-passed noise."""
    n = int(dur * SR); t = tt(n)
    y = np.sin(2 * np.pi * f * t) * np.exp(-t / decay)
    y += 0.22 * np.sin(2 * np.pi * f * 3.93 * t) * np.exp(-t / (decay * 0.22))
    rng = np.random.default_rng(seed)
    nz = signal.lfilter(*signal.butter(2, min(2200, f * 3) / (SR / 2)), rng.standard_normal(n)) * np.exp(-t / 0.012) * 0.18
    y = (y + nz) * attack_env(n, att) * tail(n, min(0.1, dur * 0.4)) * amp
    return pan(y, p)

def thump(f0=120, f1=48, dur=0.6, amp=1.0, decay=0.16, att=0.006, p=0.0, seed=2, fur=0.25):
    """The velvet low thump: a sine whose pitch falls f0 -> f1, plus a soft low-passed 'fur' of noise (no click)."""
    n = int(dur * SR); t = tt(n)
    fr = f1 + (f0 - f1) * np.exp(-t / 0.045)
    ph = 2 * np.pi * np.cumsum(fr) / SR
    y = np.sin(ph) * np.exp(-t / decay)
    rng = np.random.default_rng(seed)
    nz = signal.lfilter(*signal.butter(2, 320 / (SR / 2)), rng.standard_normal(n)) * np.exp(-t / 0.05) * fur * 3
    y = (y + nz) * attack_env(n, att) * tail(n, min(0.15, dur * 0.4)) * amp
    return pan(y, p)

def air(dur, f_from, f_to, amp=1.0, att=0.05, rel=0.25, kind='low', q=0.8, seed=3, curve=1.0, width=0.6):
    """Filtered noise whoosh with a moving cutoff (block-wise biquads, state carried); stereo by two seeds."""
    n = int(dur * SR)
    out = []
    for s in (seed, seed + 101):
        rng = np.random.default_rng(s)
        x = rng.standard_normal(n)
        y = np.zeros(n); blk = 256; zi = None
        for b in range(0, n, blk):
            u = (b / max(1, n - 1)) ** curve
            fc = f_from * (f_to / f_from) ** u
            if kind == 'low':
                bb, aa = signal.butter(4, min(fc, 16000) / (SR / 2))
            else:
                lo, hi = fc / (1 + q), fc * (1 + q)
                bb, aa = signal.butter(1, [max(lo, 30) / (SR / 2), min(hi, 16000) / (SR / 2)], btype='band')
            if zi is None or len(zi) != max(len(aa), len(bb)) - 1:
                zi = signal.lfilter_zi(bb, aa) * 0
            y[b:b + blk], zi = signal.lfilter(bb, aa, x[b:b + blk], zi=zi)
        out.append(y)
    L, R = out
    M = (L + R) / 2
    L, R = M + (L - M) * width, M + (R - M) * width
    t = tt(n)
    e = attack_env(n, att)
    r = int(rel * SR)
    e[-r:] *= np.exp(-np.arange(r) / (r / 4))
    st = np.stack([L * e, R * e], axis=1)
    return st / (np.max(np.abs(st)) + 1e-9) * amp

def pad(freqs, dur, amp=1.0, att=0.25, rel=0.6, p=0.0, tri=0.25):
    """A warm sustained chord: sine + a little triangle, slow attack, long release."""
    n = int(dur * SR); t = tt(n)
    y = np.zeros(n)
    for i, f in enumerate(freqs):
        ph = 2 * np.pi * f * t + i
        y += np.sin(ph) + tri * signal.sawtooth(ph, 0.5) * 0.5
    y /= max(1, len(freqs))
    e = attack_env(n, att)
    r = int(rel * SR)
    e[-r:] *= np.cos(np.linspace(0, np.pi / 2, r)) ** 2
    return pan(y * e * amp, p)

def cluster(notes, span, n, amp, seed, dur=0.9, decay=0.35, start=0.0, wide=0.7):
    """Sparkle: quiet high bells scattered in time and space."""
    rng = np.random.default_rng(seed)
    buf = silence(start + span + dur)
    for i in range(n):
        f = hz(notes[rng.integers(len(notes))])
        at = start + span * (i / max(1, n - 1)) ** 1.3 + rng.uniform(-0.02, 0.02)
        a = amp * rng.uniform(0.5, 1.0) * (1 - 0.4 * i / max(1, n))
        buf = place(buf, bell(f, dur, a, decay=decay, att=0.006, bright=0.5, p=rng.uniform(-wide, wide)), max(0, at))
    return buf

# ---------- the room ----------
def room_ir(rt60=1.0, pre=0.012, seed=9):
    n = int((rt60 * 1.2 + pre) * SR)
    rng = np.random.default_rng(seed)
    t = tt(n)
    tau = rt60 / 6.91
    ir = np.zeros((n, 2))
    for c in range(2):
        x = rng.standard_normal(n)
        bright = signal.lfilter(*signal.butter(2, 5200 / (SR / 2)), x) * np.exp(-t / (tau * 0.55))
        dark = signal.lfilter(*signal.butter(2, 1800 / (SR / 2)), rng.standard_normal(n)) * np.exp(-t / tau)
        y = 0.6 * bright + 0.9 * dark
        y *= attack_env(n, 0.012)
        k = int(pre * SR)
        y = np.concatenate([np.zeros(k), y[:n - k]])
        # a few early reflections
        for d, g in ((0.007, 0.5), (0.013, 0.35), (0.021, 0.28), (0.031, 0.2)):
            j = int((d + 0.002 * c) * SR)
            y[j] += g * (1 if (j + c) % 2 else -1) * 3
        ir[:, c] = y
    ir /= np.sqrt(np.sum(ir ** 2) / 2)
    return ir

IR = room_ir(0.85)

def verb(dry, wet=0.2):
    tail = np.zeros((len(dry) + len(IR) - 1, 2))
    for c in range(2):
        tail[:, c] = signal.fftconvolve(dry[:, c], IR[:, c])
    out = np.zeros_like(tail)
    out[:len(dry)] += dry * (1 - wet * 0.5)
    out += tail * wet * 0.35
    return out

# ---------- the sounds ----------
def s_idle():
    b = silence(0.5)
    for i, (f, a) in enumerate([('A4', 1.0), ('D5', 0.7), ('A4', 0.55)]):
        b = place(b, wood(hz(f), 0.25, a, decay=0.05, p=(-0.15, 0.1, -0.05)[i], seed=10 + i), 0.006 + i * 0.075)
    b = place(b, air(0.32, 500, 900, 0.08, att=0.03, rel=0.2, seed=13), 0.0)
    return verb(b, 0.14)

def s_tap():
    b = silence(0.45)
    b = place(b, wood(hz('D5'), 0.4, 1.0, decay=0.11, seed=20), 0.0)
    b = place(b, thump(170, 120, 0.3, 0.45, decay=0.06, seed=21, fur=0.08), 0.0)
    b = place(b, bell(hz('D6'), 0.4, 0.12, decay=0.12, att=0.006, bright=0.3), 0.004)
    return verb(b, 0.16)

def s_charge():
    """A rising pentatonic shimmer, under it a swelling chord and air whose filter opens: 1.15 s up, a short tail."""
    b = silence(1.5)
    seq = ['D4', 'E4', 'F#4', 'A4', 'B4', 'D5', 'E5', 'F#5', 'A5', 'B5', 'D6']
    t = 0.0
    for i, f in enumerate(seq):
        b = place(b, bell(hz(f), 0.6, 0.18 + 0.05 * i, decay=0.22, att=0.01, bright=0.45, p=0.3 * np.sin(i * 1.7)), t)
        t += 0.135 * (0.86 ** i) + 0.035
    sw = pad([hz('D3'), hz('A3'), hz('D4')], 1.25, 0.9, att=0.9, rel=0.2)
    sw *= np.linspace(0.3, 1.0, len(sw))[:, None]
    b = place(b, sw, 0.0)
    b = place(b, air(1.2, 300, 3400, 0.35, att=0.8, rel=0.12, curve=1.6, seed=30), 0.0)
    return verb(b, 0.2)

def s_release():
    """The lock lets go: a soft two-part wooden clack and a small tine."""
    b = silence(0.6)
    b = place(b, wood(hz('A3'), 0.3, 0.9, decay=0.05, seed=40), 0.0)
    b = place(b, wood(hz('D4'), 0.3, 0.7, decay=0.06, seed=41, p=0.1), 0.045)
    b = place(b, thump(140, 70, 0.3, 0.5, decay=0.07, seed=42, fur=0.15), 0.0)
    b = place(b, bell(hz('A5'), 0.5, 0.22, decay=0.2, att=0.006, bright=0.4, fm=0.6, fm_ratio=1.41), 0.05)
    return verb(b, 0.18)

def s_burst():
    """The lid bursts open: velvet thump, a warm whoosh, a blooming D chord, a little sparkle on top."""
    b = silence(2.2)
    b = place(b, thump(115, 44, 0.9, 1.0, decay=0.22, seed=50, fur=0.35), 0.0)
    b = place(b, air(0.75, 260, 2600, 0.55, att=0.02, rel=0.5, curve=0.6, seed=51), 0.0)
    for i, f in enumerate(['D4', 'F#4', 'A4', 'D5']):
        b = place(b, bell(hz(f), 1.9, 0.3 - 0.03 * i, decay=0.75, att=0.03, bright=0.5, fm=0.5, fm_ratio=2.0, fm_decay=0.25, p=(-0.3, 0.3, -0.15, 0.15)[i]), 0.03 + i * 0.012)
    b = place(b, pad([hz('D3'), hz('A3')], 1.6, 0.35, att=0.06, rel=1.2), 0.0)
    b = place(b, cluster(['A5', 'B5', 'D6', 'E6', 'F#6'], 0.5, 7, 0.07, seed=52, start=0.12), 0.0)
    return verb(b, 0.24)

def s_rise():
    """The prize rises out of the box: airy lift and a three-note pickup."""
    b = silence(1.0)
    b = place(b, air(0.65, 700, 3000, 0.4, kind='band', q=0.7, att=0.25, rel=0.3, curve=1.2, seed=60), 0.0)
    for i, f in enumerate(['A4', 'B4', 'D5']):
        b = place(b, bell(hz(f), 0.55, 0.32 + 0.08 * i, decay=0.2, att=0.012, bright=0.4, p=(-0.2, 0.0, 0.2)[i]), 0.12 + 0.11 * i)
    return verb(b, 0.2)

def s_reveal(tier):
    """A reward appears: same bell palette, richer per tier."""
    if tier == 1:
        b = silence(1.4)
        b = place(b, bell(hz('A5'), 1.3, 0.55, decay=0.5, att=0.008, bright=0.6, fm=0.4, fm_ratio=2.0), 0.0)
        b = place(b, bell(hz('D6'), 1.2, 0.5, decay=0.5, att=0.008, bright=0.5, p=0.15), 0.09)
        b = place(b, bell(hz('D5'), 1.2, 0.25, decay=0.45, att=0.01, bright=0.4, p=-0.15), 0.0)
        return verb(b, 0.2)
    if tier == 2:
        b = silence(1.8)
        for i, f in enumerate(['D5', 'F#5', 'A5', 'D6']):
            b = place(b, bell(hz(f), 1.5, 0.4 + 0.05 * i, decay=0.55 + 0.1 * i, att=0.008, bright=0.6, fm=0.4, fm_ratio=2.0, p=(-0.25, 0.1, -0.1, 0.25)[i]), i * 0.075)
        b = place(b, pad([hz('D4'), hz('A4')], 1.4, 0.22, att=0.05, rel=1.0), 0.0)
        b = place(b, cluster(['D6', 'F#6', 'A6'], 0.3, 4, 0.06, seed=72, start=0.25), 0.0)
        return verb(b, 0.24)
    b = silence(2.4)
    for i, f in enumerate(['D5', 'F#5', 'A5', 'B5', 'D6']):
        b = place(b, bell(hz(f), 1.6, 0.38 + 0.04 * i, decay=0.6, att=0.008, bright=0.6, fm=0.45, fm_ratio=2.0, p=(-0.3, 0.2, -0.1, 0.3, 0.0)[i]), i * 0.07)
    for i, f in enumerate(['D5', 'A5', 'F#6']):
        b = place(b, bell(hz(f), 2.0, 0.3, decay=0.9, att=0.02, bright=0.45, p=(-0.35, 0.35, 0.0)[i]), 0.4)
    b = place(b, pad([hz('D3'), hz('A3'), hz('F#4')], 2.0, 0.4, att=0.08, rel=1.3), 0.3)
    b = place(b, cluster(['A6', 'B6', 'D7', 'F#6'], 0.6, 8, 0.07, seed=73, start=0.42), 0.0)
    return verb(b, 0.26)

def s_sparkle():
    return verb(cluster(['D6', 'E6', 'F#6', 'A6', 'B6', 'D7'], 0.55, 10, 0.5, seed=80, dur=0.7, decay=0.22), 0.22)

def s_summary():
    """Everything is shown: a warm resolving chime, A -> D, with a low D underneath."""
    b = silence(2.4)
    for i, f in enumerate(['A4', 'D5', 'F#5', 'A5']):
        b = place(b, bell(hz(f), 0.9, 0.36, decay=0.35, att=0.008, bright=0.5, p=(-0.25, 0.25, -0.1, 0.1)[i]), i * 0.085)
    for i, f in enumerate(['D5', 'F#5', 'A5', 'D6']):
        b = place(b, bell(hz(f), 1.9, 0.27, decay=0.8, att=0.025, bright=0.5, fm=0.35, fm_ratio=2.0, fm_decay=0.3, p=(-0.3, 0.3, -0.15, 0.15)[i]), 0.36)
    b = place(b, pad([hz('D3'), hz('A3'), hz('D4')], 1.9, 0.35, att=0.12, rel=1.3), 0.3)
    b = place(b, cluster(['D6', 'F#6', 'A6', 'D7'], 0.45, 5, 0.05, seed=90, start=0.45), 0.0)
    return verb(b, 0.26)

def s_tick():
    b = silence(0.14)
    b = place(b, wood(hz('D6'), 0.12, 1.0, decay=0.018, seed=100), 0.0)
    return verb(b, 0.05)

# ---------- the box types' own touch at the burst (ws-boxtypes) ----------
def s_sig_coins():
    """Treasure and gold: a small shower of coins, bright metallic clinks (inharmonic FM) settling in the key."""
    b = silence(0.8)
    rng = np.random.default_rng(110)
    notes = ['A5', 'D6', 'B5', 'F#6', 'E6', 'A6', 'D6', 'B6', 'D7']
    t = 0.0
    for i, f in enumerate(notes):
        g = 0.42 * (0.93 ** i) * (0.8 + 0.4 * rng.random())
        b = place(b, bell(hz(f) * (1 + 0.004 * (rng.random() - 0.5)), 0.32, g, decay=0.07 + 0.04 * rng.random(), att=0.002, bright=1.2, fm=1.6, fm_ratio=2.76, fm_decay=0.03, p=float(rng.uniform(-0.45, 0.45))), t)
        t += 0.035 + 0.05 * rng.random() * (1 + i / 8)
    b = place(b, air(0.35, 2500, 6000, 0.05, kind='band', q=1.2, att=0.01, rel=0.28, seed=111), 0.0)
    return verb(b, 0.16)

def s_sig_bells():
    """Hanukkah: three warm bells (D, F#, A) rising like candles being lit, a soft low D under them."""
    b = silence(1.4)
    for i, f in enumerate(['D5', 'F#5', 'A5']):
        b = place(b, bell(hz(f), 1.05, 0.42, decay=0.42, att=0.006, bright=0.7, fm=0.9, fm_ratio=3.0, fm_decay=0.08, p=(-0.3, 0.0, 0.3)[i]), i * 0.13)
    b = place(b, bell(hz('D6'), 0.9, 0.2, decay=0.38, att=0.01, bright=0.4), 0.42)
    b = place(b, pad([hz('D3'), hz('A3')], 1.1, 0.22, att=0.04, rel=0.75), 0.0)
    return verb(b, 0.24)

def s_sig_ice():
    """Ice: glassy high chimes (pure partials, very short), a cold air shimmer that opens upward."""
    b = silence(1.3)
    for i, f in enumerate(['F#6', 'B6', 'A6', 'D7', 'E7']):
        b = place(b, bell(hz(f), 0.7, 0.3 - 0.03 * i, decay=0.16, att=0.003, bright=0.25, p=(-0.4, 0.4, -0.15, 0.2, 0.0)[i]), 0.02 + i * 0.06)
    b = place(b, air(0.9, 3000, 9000, 0.12, kind='band', q=0.9, att=0.05, rel=0.6, curve=0.8, seed=120), 0.0)
    return verb(b, 0.28)

def s_sig_pop():
    """Festive: a soft party pop (short round thump and a puff of air) and paper streamers settling."""
    b = silence(1.0)
    b = place(b, thump(420, 160, 0.18, 0.5, decay=0.025, seed=130, fur=0.5), 0.0)
    b = place(b, air(0.12, 1800, 900, 0.35, kind='band', q=0.8, att=0.004, rel=0.08, seed=131), 0.0)
    b = place(b, air(0.7, 4200, 2600, 0.07, kind='band', q=1.5, att=0.05, rel=0.45, seed=132), 0.05)
    b = place(b, cluster(['D6', 'F#6', 'A6', 'B6'], 0.35, 5, 0.08, seed=133, start=0.1, dur=0.5, decay=0.12), 0.0)
    return verb(b, 0.16)

# ---------- the gift box (ws-giftbox): its own tap, ribbon and pop (the charge, chimes and summary are shared) ----------
def s_gift_bounce():
    """A playful bounce: a soft rubbery boing (a sine that bends up then settles) on a round low thump, in the key."""
    b = silence(0.6)
    n = int(0.32 * SR); t = tt(n)
    f = hz('D4') * (1 + 0.5 * np.exp(-t / 0.03)) * (1 + 0.04 * np.sin(2 * np.pi * 9 * t) * np.exp(-t / 0.12))
    ph = 2 * np.pi * np.cumsum(f) / SR
    y = (np.sin(ph) + 0.25 * np.sin(2 * ph)) * np.exp(-t / 0.09) * attack_env(n, 0.004) * tail(n, 0.06) * 0.55
    b = place(b, pan(y, 0.0), 0.0)
    b = place(b, thump(150, 90, 0.25, 0.5, decay=0.05, seed=140, fur=0.06), 0.0)
    b = place(b, bell(hz('A5'), 0.3, 0.1, decay=0.08, att=0.004, bright=0.3), 0.012)
    return verb(b, 0.14)

def s_gift_ribbon():
    """The ribbon lets go: a silky swish that rises, a soft satin flutter and a little magic run up the scale."""
    b = silence(1.0)
    b = place(b, air(0.42, 900, 4200, 0.4, kind='band', q=1.1, att=0.06, rel=0.22, curve=0.8, seed=150, width=0.8), 0.0)
    b = place(b, air(0.25, 2400, 5200, 0.12, kind='band', q=2.0, att=0.02, rel=0.15, seed=151), 0.12)
    for i, f in enumerate(['D5', 'E5', 'F#5', 'A5', 'B5', 'D6']):
        b = place(b, bell(hz(f), 0.5, 0.16 + 0.02 * i, decay=0.16, att=0.006, bright=0.5, p=-0.4 + 0.16 * i), 0.05 + i * 0.045)
    return verb(b, 0.22)

def s_gift_pop():
    """The lid pops: a round, satisfying pop (short body, bright tip), a whoosh of air, a bloom and a cheerful chime."""
    b = silence(2.2)
    b = place(b, thump(260, 120, 0.22, 0.9, decay=0.035, seed=160, fur=0.3), 0.0)
    b = place(b, thump(95, 45, 0.7, 0.7, decay=0.16, seed=161, fur=0.25), 0.0)
    n = int(0.05 * SR); t = tt(n)
    tip = np.sin(2 * np.pi * np.cumsum(hz('A5') * (1.6 - 0.6 * t / 0.05)) / SR) * np.exp(-t / 0.012) * attack_env(n, 0.002) * 0.35
    b = place(b, pan(tip, 0.0), 0.0)
    b = place(b, air(0.6, 400, 3000, 0.45, att=0.01, rel=0.45, curve=0.6, seed=162), 0.0)
    for i, f in enumerate(['D5', 'F#5', 'A5', 'D6']):
        b = place(b, bell(hz(f), 1.6, 0.26 - 0.02 * i, decay=0.6, att=0.02, bright=0.55, fm=0.5, fm_ratio=2.0, fm_decay=0.2, p=(-0.3, 0.3, -0.15, 0.15)[i]), 0.04 + i * 0.012)
    for i, f in enumerate(['A5', 'D6', 'F#6']):
        b = place(b, bell(hz(f), 1.0, 0.3, decay=0.35, att=0.006, bright=0.6, p=(-0.2, 0.0, 0.2)[i]), 0.36 + i * 0.08)
    b = place(b, cluster(['D6', 'E6', 'F#6', 'A6', 'B6'], 0.5, 7, 0.06, seed=163, start=0.1), 0.0)
    return verb(b, 0.24)

# name -> (builder, loudness relative to the loudest, in dB of momentary K-weighted loudness)
SOUNDS = {
    'idle': (s_idle, -16), 'tap': (s_tap, -7), 'charge': (s_charge, -6), 'release': (s_release, -7), 'burst': (s_burst, 0),
    'rise': (s_rise, -6), 'reveal1': (lambda: s_reveal(1), -4), 'reveal2': (lambda: s_reveal(2), -2.5), 'reveal3': (lambda: s_reveal(3), -1),
    'sparkle': (s_sparkle, -9), 'summary': (s_summary, -1), 'tick': (s_tick, -14),
    'sig-coins': (s_sig_coins, -8), 'sig-bells': (s_sig_bells, -7), 'sig-ice': (s_sig_ice, -9), 'sig-pop': (s_sig_pop, -8),
    'gift-bounce': (s_gift_bounce, -8), 'gift-ribbon': (s_gift_ribbon, -8), 'gift-pop': (s_gift_pop, 0),
}

# ---------- mastering ----------
def kweight(x):
    b1, a1 = [1.53512485958697, -2.69169618940638, 1.19839281085285], [1.0, -1.69065929318241, 0.73248077421585]
    b2, a2 = [1.0, -2.0, 1.0], [1.0, -1.99004745483398, 0.99007225036621]
    return signal.lfilter(b2, a2, signal.lfilter(b1, a1, x, axis=0), axis=0)

def loudness(x, win):
    """Max K-weighted loudness over windows of `win` seconds (100 ms hop), the sound padded with silence."""
    k = kweight(np.concatenate([x, np.zeros((int(win * SR), 2))]))
    n, hop = int(win * SR), int(0.1 * SR)
    best = -120.0
    for i in range(0, max(1, len(k) - n + 1), hop):
        ms = np.mean(k[i:i + n] ** 2, axis=0).sum()
        if ms > 0:
            best = max(best, -0.691 + 10 * np.log10(ms))
    return best

def tidy(x):
    """High-pass 35 Hz (no DC, no rumble), roll off above 11 kHz, trim the tail at -60 dB, cosine fades to zero."""
    x = signal.sosfiltfilt(signal.butter(2, 35 / (SR / 2), 'high', output='sos'), x, axis=0)
    x = signal.sosfilt(signal.butter(2, 11000 / (SR / 2), output='sos'), x, axis=0)
    a = np.max(np.abs(x), axis=1)
    thr = np.max(a) * 10 ** (-60 / 20)
    last = np.nonzero(a > thr)[0]
    x = x[:last[-1] + 1 + int(0.01 * SR)] if len(last) else x
    fi, fo = int(0.003 * SR), min(int(0.04 * SR), len(x) // 3)
    x[:fi] *= (0.5 - 0.5 * np.cos(np.pi * np.arange(fi) / fi))[:, None]
    x[-fo:] *= (0.5 + 0.5 * np.cos(np.pi * np.arange(fo) / fo))[:, None]
    x[0] = 0; x[-1] = 0
    return x

def master():
    raw = {k: tidy(f()) for k, (f, _) in SOUNDS.items()}
    # relative loudness by momentary loudness, then one offset so the loudest sits at -18 LUFS short-term
    mom = {k: loudness(v, 0.4) for k, v in raw.items()}
    rel = {k: SOUNDS[k][1] for k in raw}
    gains = {k: 10 ** ((rel[k] - mom[k]) / 20) for k in raw}
    shaped = {k: raw[k] * gains[k] for k in raw}
    loud = max(loudness(shaped[k], 3.0) for k in ('burst', 'reveal3', 'summary'))
    off = 10 ** ((-18 - loud) / 20)
    out = {}
    for k, v in shaped.items():
        v = v * off
        pk = np.max(np.abs(v))
        if pk > 10 ** (-1.2 / 20):
            v *= 10 ** (-1.2 / 20) / pk
        out[k] = v
    return out

# ---------- export + checks ----------
def write_wav(path, x):
    y = np.clip(np.round(x * 32767), -32768, 32767).astype('<i2')
    with wave.open(path, 'wb') as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes(y.tobytes())

def run(argv):
    subprocess.run([FFMPEG, '-hide_banner', '-loglevel', 'error', '-y', *argv], check=True)

def decode(path):
    p = subprocess.run([FFMPEG, '-hide_banner', '-loglevel', 'error', '-i', path, '-f', 'f32le', '-ac', '2', '-ar', str(SR), '-'], check=True, capture_output=True)
    return np.frombuffer(p.stdout, dtype='<f4').reshape(-1, 2).astype(np.float64)

def metrics(x):
    f, P = signal.welch(x.mean(axis=1), SR, nperseg=2048)
    hi = P[f > 8000].sum() / max(P.sum(), 1e-20)
    mono = x.mean(axis=1)
    e_st = np.sum(x ** 2) / 2
    return {k: float(v) for k, v in {
        'dur_s': round(len(x) / SR, 3),
        'peak_dbfs': round(20 * np.log10(np.max(np.abs(x)) + 1e-12), 2),
        'mom_lufs': round(loudness(x, 0.4), 2), 'short_lufs': round(loudness(x, 3.0), 2),
        'dc': float(f'{np.mean(x):.2e}'),
        'above_8k_pct': round(100 * hi, 3),
        'mono_loss_db': round(10 * np.log10((np.sum(mono ** 2) + 1e-20) / (e_st + 1e-20)), 2),
        'start_abs': float(f'{np.max(np.abs(x[:24])):.1e}'), 'end_abs': float(f'{np.max(np.abs(x[-24:])):.1e}'),
    }.items()}

def plot(name, x, path):
    import matplotlib
    matplotlib.use('Agg')
    import matplotlib.pyplot as plt
    fig, (a, b) = plt.subplots(2, 1, figsize=(7, 3.6), dpi=80, gridspec_kw={'height_ratios': [1, 2]})
    t = np.arange(len(x)) / SR
    a.plot(t, x[:, 0], lw=0.4, color='#16b89d'); a.plot(t, x[:, 1], lw=0.4, color='#5b3fa8', alpha=0.6)
    a.axhline(10 ** (-1 / 20), color='#c0263a', lw=0.6, ls='--'); a.axhline(-10 ** (-1 / 20), color='#c0263a', lw=0.6, ls='--')
    a.set_xlim(0, t[-1]); a.set_ylim(-1, 1); a.set_title(name, fontsize=9); a.tick_params(labelsize=7)
    b.specgram(x.mean(axis=1), NFFT=1024, Fs=SR, noverlap=768, cmap='magma', vmin=-140)
    b.axhline(8000, color='w', lw=0.5, ls=':'); b.set_ylim(0, 16000); b.tick_params(labelsize=7); b.set_ylabel('Hz', fontsize=7)
    fig.tight_layout(); fig.savefig(path); plt.close(fig)

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--evidence'); ap.add_argument('--reel'); ap.add_argument('--out', default=OUT)
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    snds = master()
    tmp = tempfile.mkdtemp(prefix='gm-sfx-')
    report, total = {}, 0
    for k, x in snds.items():
        wav = os.path.join(tmp, k + '.wav'); write_wav(wav, x)
        webm, mp3 = os.path.join(a.out, k + '.webm'), os.path.join(a.out, k + '.mp3')
        run(['-i', wav, '-c:a', 'libopus', '-b:a', '32k', '-vbr', 'on', '-application', 'audio', '-map_metadata', '-1', '-f', 'webm', webm])
        run(['-i', wav, '-c:a', 'libmp3lame', '-b:a', '56k', '-map_metadata', '-1', '-id3v2_version', '0', mp3])
        m = metrics(x)
        dec = decode(webm)
        m['opus_peak_dbfs'] = round(20 * np.log10(np.max(np.abs(dec)) + 1e-12), 2)
        m['webm_kb'] = round(os.path.getsize(webm) / 1024, 1); m['mp3_kb'] = round(os.path.getsize(mp3) / 1024, 1)
        total += os.path.getsize(webm) + os.path.getsize(mp3)
        report[k] = m
        if a.evidence:
            os.makedirs(a.evidence, exist_ok=True)
            plot(k, dec, os.path.join(a.evidence, f'sfx-{k}.png'))
    report['_total_kb'] = round(total / 1024, 1)
    for k, m in report.items():
        print(k, json.dumps(m) if isinstance(m, dict) else m)
    if a.evidence:
        with open(os.path.join(a.evidence, 'sfx-metrics.json'), 'w') as f:
            json.dump(report, f, indent=1)
    if a.reel:
        reel = silence(0.3)
        for k in SOUNDS:
            reel = np.concatenate([reel, decode(os.path.join(a.out, k + '.webm')), silence(0.7)])
        wav = os.path.join(tmp, 'reel.wav'); write_wav(wav, reel)
        os.makedirs(os.path.dirname(os.path.abspath(a.reel)), exist_ok=True)
        run(['-i', wav, '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', a.reel])
        print('reel', a.reel, 'order:', ', '.join(SOUNDS))
    # hard limits
    bad = [k for k, m in report.items() if not k.startswith('_') and (m['peak_dbfs'] > -1 or m['webm_kb'] > 30 or m['mp3_kb'] > 30)]
    if bad or report['_total_kb'] > 360:  # 12 opening sounds + 4 type signatures (ws-boxtypes) + 3 gift sounds (ws-giftbox), both formats
        print('LIMITS FAILED', bad, report['_total_kb']); sys.exit(1)
    print('SFX_OK', report['_total_kb'], 'KB')

if __name__ == '__main__':
    main()
