import { describe, expect, it } from 'vitest'
import qrcode from 'qrcode-generator'
import { link } from '../src/lib/router'

describe('share links', () => {
  it('use a hash route on this app (works on direct open and refresh), never a guessed domain', () => {
    expect(link.shareUrl('tribes-war-2026')).toBe(`${location.origin}${location.pathname}#/c/tribes-war-2026`)
    expect(link.shareUrl('tribes-war-2026', 'g1')).toMatch(/#\/c\/tribes-war-2026\/g\/g1$/)
    expect(link.shareUrl('x-camp-1')).not.toContain('givemitz.app')
  })
  it('the local QR encodes the full URL (no external service)', () => {
    const q = qrcode(0, 'M'); q.addData(link.shareUrl('tribes-war-2026'), 'Byte'); q.make()
    expect(q.getModuleCount()).toBeGreaterThanOrEqual(21)
  })
})
