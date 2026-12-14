// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
// @ts-expect-error plain .mjs build script
import { buildEngine, OUT } from '../scripts/build-quiz-engine.mjs'

describe('GiveMitz Live: the server runs the same engine as the app', () => {
  it('live-quiz-engine.gen.mjs is up to date with src/features/quiz/engine.ts', async () => {
    expect(readFileSync(OUT, 'utf8')).toBe(await buildEngine())
  }, 30000)
})
