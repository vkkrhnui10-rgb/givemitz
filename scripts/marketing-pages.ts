/**
 * ws-commerce, package 3: writes one static HTML page per audience at /for/<slug>/index.html (the SPA shell with that
 * page's own title, description, canonical, social image and JSON-LD), copies the original social images
 * (src/assets/og/<slug>.png, made by scripts/og-images.py) to /og/, and writes /sitemap-pages.xml when the approved public
 * origin is known, and then also the home page's canonical and share preview inside index.html (og/home.png).
 * Runs after Vite has written index.html, in every build (dev server untouched).
 */
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { Plugin } from 'vite'
import { AUDIENCES } from '../src/content/audiences.ts'
import { SITE_PAGES } from '../src/content/pages.ts'
import { audienceHead, audienceShell, clean, llmsTxt, pageHead, pagesSitemap, withHomeHead } from '../src/lib/marketingSeo.ts'

const OG_DIR = fileURLToPath(new URL('../src/assets/og/', import.meta.url))

export function marketingPages(origin: string | null, supabase: string | null = null): Plugin {
  return {
    name: 'marketing-pages',
    apply: 'build',
    enforce: 'post',
    generateBundle: {
      order: 'post',
      handler(_opts, bundle) {
        const shell = bundle['index.html']
        if (!shell || shell.type !== 'asset') { this.warn('marketing-pages: index.html not in the bundle, landing pages not written'); return }
        const html = String(shell.source)
        for (const a of AUDIENCES) {
          this.emitFile({ type: 'asset', fileName: `for/${a.slug}/index.html`, source: audienceShell(html, audienceHead(a, origin)) })
          const og = `${OG_DIR}${a.slug}.png`
          if (existsSync(og)) this.emitFile({ type: 'asset', fileName: `og/${a.slug}.png`, source: readFileSync(og) })
          else this.warn(`marketing-pages: no social image for ${a.slug} (run scripts/og-images.py)`)
        }
        for (const p of SITE_PAGES) this.emitFile({ type: 'asset', fileName: `${p.slug}/index.html`, source: audienceShell(html, pageHead(p, origin), '../') })
        // the page under every campaign address: functions/c/[[path]].js adds the campaign's own name and picture. Its files are
        // asked for from the root, because /c/<slug> has no fixed depth. Never indexed as it is.
        this.emitFile({ type: 'asset', fileName: 'campaign-page/index.html', source: audienceShell(html, { title: 'קמפיין מעשים טובים | GiveMitz', description: 'קמפיין מעשים טובים בקהילה. מצטרפים, עושים טוב וצוברים נקודות ביחד.', robots: 'noindex, nofollow', canonical: null, image: origin ? `${origin}/og/home.png` : null, jsonld: {} }, '/') })
        this.emitFile({ type: 'asset', fileName: 'site.json', source: JSON.stringify({ origin, supabase }) })
        if (origin) {
          this.emitFile({ type: 'asset', fileName: 'sitemap-pages.xml', source: pagesSitemap(origin, AUDIENCES.map((a) => a.slug), SITE_PAGES.map((p) => p.slug)) })
          // The one address people type into Search Console: an index of the two maps.
          this.emitFile({ type: 'asset', fileName: 'sitemap.xml', source: `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <sitemap><loc>${origin}/sitemap-pages.xml</loc></sitemap>\n  <sitemap><loc>${origin}/sitemap-campaigns.xml</loc></sitemap>\n</sitemapindex>\n` })
          const about = clean(/<meta\s+name="description"\s+content="([^"]*)"/i.exec(html)?.[1] ?? 'GiveMitz')
          this.emitFile({ type: 'asset', fileName: 'llms.txt', source: llmsTxt(origin, about, SITE_PAGES, AUDIENCES) })
        }
        // the home page's own share preview (part 12): written into index.html itself, only with the approved origin
        if (origin) {
          shell.source = withHomeHead(html, origin)
          if (existsSync(`${OG_DIR}home.png`)) this.emitFile({ type: 'asset', fileName: 'og/home.png', source: readFileSync(`${OG_DIR}home.png`) })
          else this.warn('marketing-pages: no social image for the home page (run scripts/og-images.py)')
        }
      },
    },
  }
}
