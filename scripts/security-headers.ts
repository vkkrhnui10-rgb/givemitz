// ws-infra (phase 2, package 2): Content-Security-Policy and security headers for the static builds (dist, dist-public,
// dist-staging), written into the Cloudflare Pages `_headers` file. Used by vite.config.ts and by
// scripts/check-security-headers.mjs + tests/infra-security-headers.test.ts. No imports besides node:crypto.
//
// Policy, and why each piece is there:
// - script-src 'self' + the sha256 of every inline <script> the build emits (the "anim" class flag and the route-preload
//   script) + https://challenges.cloudflare.com (Turnstile api.js, loaded only on a live join). No 'unsafe-inline',
//   no 'unsafe-eval' (the bundle has no eval/new Function; checked).
// - style-src-elem 'self': stylesheets only from our own files (no injected <style>).
//   style-src-attr 'unsafe-inline': React `style={{…}}` goes through CSSOM (not blocked anyway), but the Turnstile
//   widget and canvas/SVG helpers may set style attributes. An attribute cannot load anything or read the page.
//   style-src 'self' 'unsafe-inline' is only the fallback for browsers without the -elem/-attr split (Safari < 15.4).
// - img-src 'self' data: blob: https: — campaign logos/covers live on the owner's R2 public origin (server config, not in
//   the client build), QR codes are data: SVG, proof previews and exports are blob:. Images cannot run code.
// - connect-src 'self' + the Supabase project origin of THIS build (Edge functions, Auth, Storage snapshots) + Turnstile.
//   The live quiz connects to wss://<project>.supabase.co/realtime/v1: a https: source does not cover wss:, so the same
//   project origin is listed with wss: too (same host, nothing else).
// - frame-src 'self' (the live page preview in Settings) + Turnstile. frame-ancestors 'self': the app frames itself in
//   that preview, so 'none' would break it; no other site may frame it (clickjacking). X-Frame-Options SAMEORIGIN matches.
// - worker-src 'self' (the PWA service worker sw.js), manifest-src 'self', object-src 'none', base-uri 'self',
//   form-action 'self', upgrade-insecure-requests.
import { createHash } from 'node:crypto'

export const TURNSTILE = 'https://challenges.cloudflare.com'

/** https origin of the Supabase project for this build, or null (demo build: no backend at all). */
export function supabaseOrigin(url: string | undefined | null): string | null {
  try { const u = new URL(url ?? ''); return u.protocol === 'https:' && /\.supabase\.co$/.test(u.hostname) ? u.origin : null } catch { return null }
}

/** Bodies of inline scripts the browser would execute (classic or module, no src). JSON-LD and other data blocks are not scripts. */
export function inlineScripts(html: string): string[] {
  const out: string[] = []
  for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    const attrs = m[1]
    if (/\bsrc\s*=/.test(attrs)) continue
    const type = /\btype\s*=\s*["']?([^"'\s>]+)/i.exec(attrs)?.[1]?.toLowerCase()
    if (type && !['module', 'text/javascript', 'application/javascript'].includes(type)) continue
    out.push(m[2])
  }
  return out
}

export const sha256 = (s: string) => `'sha256-${createHash('sha256').update(s, 'utf8').digest('base64')}'`

export function contentSecurityPolicy(o: { supabase: string | null; scriptHashes: string[] }): string {
  const api = o.supabase ? [o.supabase] : []
  const hashes = [...new Set(o.scriptHashes)].sort()
  return [
    `default-src 'self'`,
    `script-src 'self' ${[...hashes, TURNSTILE].join(' ')}`,
    `style-src 'self' 'unsafe-inline'`,
    `style-src-elem 'self'`,
    `style-src-attr 'unsafe-inline'`,
    `img-src 'self' data: blob: https:`,
    `font-src 'self'`,
    `connect-src ${["'self'", ...api, ...api.map((a) => a.replace(/^https:/, 'wss:')), TURNSTILE].join(' ')}`,
    `frame-src 'self' ${TURNSTILE}`,
    `worker-src 'self'`,
    `manifest-src 'self'`,
    `media-src 'self' blob:`,
    `object-src 'none'`,
    `base-uri 'self'`,
    `form-action 'self'`,
    `frame-ancestors 'self'`,
    `upgrade-insecure-requests`,
  ].join('; ')
}

/**
 * camera and microphone: only our own pages, for the live quiz host's voice (src/features/quiz/media.ts, getUserMedia). The
 * browser still asks the host. An empty list here blocks the microphone without asking, which made hosting from afar
 * impossible on the real site (found 2026-12-22; tests/infra-security-headers.test.ts keeps the two in step).
 * Photo proof uses <input type="file" capture>, which needs no permission. Every other powerful feature is off.
 * clipboard-write stays default (share links).
 */
export const PERMISSIONS_POLICY = 'camera=(self), microphone=(self), geolocation=(), payment=(), usb=(), serial=(), bluetooth=(), hid=(), midi=(), magnetometer=(), gyroscope=(), accelerometer=(), browsing-topics=()'

/** The `/*` block of `_headers` (Cloudflare Pages). HSTS without includeSubDomains/preload: the owner decides those at the zone.
 *  No Cross-Origin-Resource-Policy: /c/<slug> SEO pages (campaign-seo) load these assets from another origin. */
export function securityBlock(csp: string): string {
  return [
    `  Content-Security-Policy: ${csp}`,
    '  X-Content-Type-Options: nosniff',
    '  Referrer-Policy: strict-origin-when-cross-origin',
    '  X-Frame-Options: SAMEORIGIN',
    `  Permissions-Policy: ${PERMISSIONS_POLICY}`,
    '  Strict-Transport-Security: max-age=15552000',
  ].join('\n') + '\n'
}

/** Parses `_headers` into {path: {header: value}} (Cloudflare Pages syntax: path lines, then indented `Name: value`). */
export function parseHeadersFile(text: string): Record<string, Record<string, string>> {
  const out: Record<string, Record<string, string>> = {}
  let cur: Record<string, string> | null = null
  for (const line of text.split('\n')) {
    if (!line.trim() || line.trim().startsWith('#')) continue
    if (!/^\s/.test(line)) { cur = out[line.trim()] ??= {}; continue }
    const i = line.indexOf(':')
    if (cur && i > 0) cur[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim()
  }
  return out
}

/** CSP string → {directive: [sources]} */
export function parseCsp(csp: string): Record<string, string[]> {
  return Object.fromEntries(csp.split(';').map((d) => d.trim()).filter(Boolean).map((d) => { const [k, ...v] = d.split(/\s+/); return [k.toLowerCase(), v] }))
}
