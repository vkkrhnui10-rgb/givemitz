import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

/**
 * `npm run build:public` — a build that can be hosted publicly:
 * the Polin trial files are NOT copied, and Heebo (Google Fonts, free) is used instead.
 * `npm run dev` / `npm run build` keep Polin for local sketching.
 */
const PUBLIC_FONT = process.env.VITE_PUBLIC_FONT === '1'

const publicFont = (): Plugin => ({
  name: 'public-font',
  transformIndexHtml(html) {
    return html
      .replace(/\s*<link rel="preload" href="\/fonts\/polin[^>]*>/g, '')
      .replace('href="/favicon.svg"', 'href="./favicon.svg"')
  },
  // publicDir is off here so no trial font files leak into the public build; the favicon is the one file it needs.
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'favicon.svg', source: readFileSync(new URL('./public/favicon.svg', import.meta.url)) })
  },
})

export default defineConfig({
  base: './',
  plugins: [react(), ...(PUBLIC_FONT ? [publicFont()] : [])],
  publicDir: PUBLIC_FONT ? false : 'public',
  resolve: {
    alias: [
      // Vendored backend integration (R37+), synced by scripts/sync-integration.mjs. Never edited by hand.
      { find: /^gm\//, replacement: fileURLToPath(new URL('./src/vendor/gm/', import.meta.url)) },
      ...(PUBLIC_FONT ? [{ find: /^\.\/styles\/fonts\.css$/, replacement: fileURLToPath(new URL('./src/styles/fonts-public.css', import.meta.url)) }] : []),
    ],
  },
  build: { outDir: PUBLIC_FONT ? 'dist-public' : 'dist' },
})
