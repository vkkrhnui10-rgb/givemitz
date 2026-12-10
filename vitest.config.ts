import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

// Contract/mock tests of the web app. Separate from the backend's node --test suite. Not a DB/Edge acceptance.
export default defineConfig({
  resolve: { alias: [{ find: /^gm\//, replacement: fileURLToPath(new URL('./src/vendor/gm/', import.meta.url)) }] },
  test: { environment: 'jsdom', include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'], restoreMocks: true },
})
