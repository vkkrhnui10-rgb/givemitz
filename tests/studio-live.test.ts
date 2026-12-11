/** Live campaign numbers on a flyer, and the files made in the browser (PDF, ZIP). */
import { describe, expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { makeDocument } from 'gm/studio/editor-model.mjs'
import { validatePro } from 'gm/studio/pro-model.mjs'
import type { Campaign, Snapshot } from '../src/domain/app'
import type { ProDoc, ProText } from '../src/domain/studio'
import { compose } from '../src/pages/dashboard/studio/compose'
import { labelsOnly, liveFrom, liveLayer, liveText, withLive } from '../src/pages/dashboard/studio/live'
import { pdfOf, zipOf } from '../src/pages/dashboard/studio/files'

const c = { groups: [{ id: 'a', name: 'ו׳1' }, { id: 'b', name: 'ו׳2' }, { id: 'c', name: 'ה׳3' }], goal: { label: 'מעשים', target: 2000 }, startsAt: '2026-12-10T08:00:00Z', durationHours: 72 } as unknown as Campaign
const s = { groups: [{ id: 'a', points: 398 }, { id: 'b', points: 412 }, { id: 'c', points: 398 }], participants: 120, approvedPoints: 1208, approvedReports: 1040, goalValue: 1040 } as unknown as Snapshot
const now = Date.parse('2026-12-11T08:00:00Z')

describe('live numbers', () => {
  it('ranks groups by points, ties share a place, and writes each kind', () => {
    const d = liveFrom(c, s, now)
    expect(d.groups.map((g) => [g.name, g.place])).toEqual([['ו׳2', 1], ['ו׳1', 2], ['ה׳3', 2]])
    expect(liveText('rank', d).split('\n')[0]).toContain('ו׳2')
    expect(liveText('goal', d)).toBe('52% מהיעד')
    expect(liveText('time', d)).toBe('נשארו 2 ימים')
    expect(liveText('time', { ...d, now: d.endsAt - 30 * 36e5 })).toBe('נשארו 30 שעות')
    expect(liveText('time', { ...d, now: d.endsAt + 1 })).toBe('המבצע הסתיים')
    expect(liveText('grank', { ...d, group: d.groups[2] })).toBe('מקום 2 מתוך 3')
    expect(liveText('participants', null)).toBe('כמה משתתפים')
  })
  it('is written only for drawing: the saved design keeps the label, never a number', () => {
    const base = compose(makeDocument({ type: 'achievement', title: 'מבצע', headline: 'עשינו', metrics: [] }, { theme: 'youth', format: 'square' }), {})
    const l = liveLayer('points', 'square')
    const doc: ProDoc = { ...base, scene: [...base.scene, l] }
    const drawn = withLive(doc, liveFrom(c, s, now))
    expect((drawn.scene.at(-1) as ProText).text).toMatch(/1,208|1٬208|1208/)
    expect((labelsOnly(drawn).scene.at(-1) as ProText).text).toBe('סך הנקודות')
    expect(() => validatePro(labelsOnly(drawn))).not.toThrow()
  })
})

describe('files made in the browser', () => {
  it('a ZIP that a standard reader opens, with Hebrew names', async () => {
    const z = await zipOf([{ name: 'פלייר - ו׳1.png', blob: new Blob(['abc']) }, { name: 'b.png', blob: new Blob(['hello world']) }])
    const dir = mkdtempSync(join(tmpdir(), 'zip-')), p = join(dir, 'x.zip')
    writeFileSync(p, Buffer.from(await z.arrayBuffer()))
    const out = execFileSync('python3', ['-I', '-c', 'import sys,zipfile;z=zipfile.ZipFile(sys.argv[1]);print(z.testzip());print("|".join(z.namelist()));print(z.read("b.png").decode())', p]).toString()
    expect(out).toBe('None\nפלייר - ו׳1.png|b.png\nhello world\n')
  })
  it('a PDF with one page per picture and a cross-reference table that points at its objects', async () => {
    const jpeg = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: 'image/jpeg' })
    const pdf = new TextDecoder('latin1').decode(await (await pdfOf([{ jpeg, w: 1080, h: 1080 }, { jpeg, w: 1080, h: 1920 }])).arrayBuffer())
    expect(pdf.startsWith('%PDF-1.4')).toBe(true)
    expect(pdf).toContain('/Count 2')
    const xref = Number(pdf.match(/startxref\n(\d+)/)![1])
    expect(pdf.slice(xref, xref + 4)).toBe('xref')
    const offs = [...pdf.slice(xref).matchAll(/(\d{10}) 00000 n/g)].map((m) => Number(m[1]))
    offs.forEach((o, i) => expect(pdf.slice(o, o + `${i + 1} 0 obj`.length)).toBe(`${i + 1} 0 obj`))
    expect(pdf).toContain('/MediaBox [0 0 810.00 1440.00]')
  })
})

describe('background removal is offered only where the deployment set a model', () => {
  it('is off without VITE_GM_BG_MODEL, so nothing is downloaded or shown', async () => {
    const { bgAvailable } = await import('../src/pages/dashboard/studio/bg/removeBg')
    expect(bgAvailable()).toBe(false)
  })
  it('reads the model settings from its manifest and refuses a bad one', async () => {
    const { readManifest } = await import('../src/pages/dashboard/studio/bg/removeBg')
    const base = new URL('https://example.test/models/ben3/')
    const sha = 'a'.repeat(64)
    const m = readManifest({ parts: ['p0.bin', 'p1.bin'], sha256: sha, size: 384, mean: [0.485, 0.456, 0.406], std: [0.229, 0.224, 0.225], output: 'clip' }, base)
    expect(m.list).toEqual(['https://example.test/models/ben3/p0.bin', 'https://example.test/models/ben3/p1.bin'])
    expect([m.size, m.output, m.mean[0], m.std[2], m.bytes]).toEqual([384, 'clip', 0.485, 0.225, 0])
    expect(readManifest({ parts: ['x'], sha256: sha, bytes: 230_000_000 }, base).bytes).toBe(230_000_000)
    // An older manifest (parts and checksum only) keeps the IS-Net defaults.
    expect(readManifest({ parts: ['x'], sha256: sha }, base)).toMatchObject({ size: 1024, output: 'minmax', mean: [0.5, 0.5, 0.5], std: [1, 1, 1] })
    for (const bad of [{ parts: ['../x'], sha256: sha }, { parts: ['a/b'], sha256: sha }, { parts: [], sha256: sha }, { parts: ['x'], sha256: 'zz' },
      { parts: ['x'], sha256: sha, size: 500 }, { parts: ['x'], sha256: sha, output: 'eval' }, { parts: ['x'], sha256: sha, std: [0, 1, 1] }])
      expect(() => readManifest(bad, base)).toThrow('MODEL_MANIFEST')
  })
  it('scales pixels into planes the way the model was trained', async () => {
    const { toInput } = await import('../src/pages/dashboard/studio/bg/removeBg')
    const px = new Uint8ClampedArray([255, 0, 128, 255, 0, 255, 0, 255, 0, 0, 0, 255, 255, 255, 255, 255])
    const x = toInput(px, 2, [0.5, 0.5, 0.5], [0.5, 0.5, 0.5])
    expect(x.length).toBe(12)
    expect(Array.from(x.slice(0, 4))).toEqual([1, -1, -1, 1])
    expect(Array.from(x.slice(4, 8))).toEqual([-1, 1, -1, 1])
    expect(x[8]).toBeCloseTo(128 / 255 * 2 - 1, 5)
  })
})
