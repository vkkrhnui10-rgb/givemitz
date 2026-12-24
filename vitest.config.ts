import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

const alias = [{ find: /^gm\//, replacement: fileURLToPath(new URL('./src/vendor/gm/', import.meta.url)) }]
// Date code is checked in two fixed zones on every `npm test` (review 12.12 19:30): Israel and UTC. Each project sets TZ
// and its setup file refuses to run unless the runtime really is in that zone, so these runs cannot silently fall back
// to the machine's zone. The generator schema test runs in both zones (it caught the "one day back" bug).
const TZ_FILES = ['tests/date-tz/**/*.test.ts', 'tests/date-tz/**/*.test.tsx', 'tests/generator-schema.test.ts']
const tzProject = (name: string, tz: string) => ({
  resolve: { alias },
  test: {
    name, environment: 'jsdom', include: TZ_FILES, restoreMocks: true,
    env: { TZ: tz, GM_EXPECT_TZ: tz }, setupFiles: ['tests/date-tz/setup-tz.ts'],
  },
})

// Contract/mock tests of the web app. Separate from the backend's node --test suite. Not a DB/Edge acceptance.
export default defineConfig({
  resolve: { alias },
  test: {
    projects: [
      { resolve: { alias }, test: { name: 'app', environment: 'jsdom', include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'], exclude: TZ_FILES, restoreMocks: true, testTimeout: 20000 } },
      tzProject('tz-jerusalem', 'Asia/Jerusalem'),
      tzProject('tz-utc', 'UTC'),
    ],
  },
})
