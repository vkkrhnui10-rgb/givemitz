import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
// @ts-expect-error plain JS (a Cloudflare Pages Function)
import { campaignHead } from '../functions/_lib/campaign-head.js'

describe('the picture of a campaign link', () => {
  const head = (name: string) => campaignHead({ name }, 'abc', 'https://givemitz.co.il', false)
  it('is the campaign’s own card, with an address that changes with the name', () => {
    expect(head('א').image).toMatch(/^https:\/\/givemitz\.co\.il\/og\/c\/abc\.png\?v=/)
    expect(head('א').image).not.toBe(head('ב').image)
  })
  it('the generated backgrounds and letters are in the build', () => {
    const letters = JSON.parse(readFileSync(join(__dirname, '../public/og-card/letters.json'), 'utf8'))
    expect(Object.keys(letters)).not.toHaveLength(0)
  })
})
