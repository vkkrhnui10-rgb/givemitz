import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

/**
 * Fonts: Polin is a TRIAL font and Bingo has no licence, so neither may reach any build output.
 * Only the dev server (`npm run dev`) loads src/styles/fonts.css (Polin/Bingo, if the files are present locally).
 * Every `vite build` — `npm run build`, `build:public`, `build:staging` — swaps it for fonts-public.css (Heebo, OFL).
 * `npm run build:public` additionally turns publicDir off and writes to dist-public.
 * scripts/check-font-licence.mjs verifies the outputs.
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

export default defineConfig(({ command }) => {
  const licensedFontsOnly = command === 'build' || PUBLIC_FONT
  return {
    base: './',
    plugins: [react(), ...(PUBLIC_FONT ? [publicFont()] : [])],
    publicDir: PUBLIC_FONT ? false : 'public',
    resolve: {
      alias: [
        // Vendored backend integration (R37+), synced by scripts/sync-integration.mjs. Never edited by hand.
        { find: /^gm\//, replacement: fileURLToPath(new URL('./src/vendor/gm/', import.meta.url)) },
        ...(licensedFontsOnly ? [{ find: /^\.\/styles\/fonts\.css$/, replacement: fileURLToPath(new URL('./src/styles/fonts-public.css', import.meta.url)) }] : []),
      ],
    },
    build: { outDir: PUBLIC_FONT ? 'dist-public' : 'dist' },
  }
})
