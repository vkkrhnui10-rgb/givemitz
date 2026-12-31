import { readPath, settlePath, siteRoot } from './paths'
import { LIVE } from '../config/live'
import { useEffect, useState } from 'react'

export type Route =
  | { name: 'home' }
  | { name: 'start' }
  | { name: 'branches' }
  | { name: 'login' }
  | { name: 'reset' }
  | { name: 'campaigns' }
  | { name: 'dashboard'; id?: string; tab?: string; sub?: string }
  | { name: 'campaign'; slug: string }
  | { name: 'group'; slug: string; group: string }
  | { name: 'help'; guide?: string } // part 6: #/help/<guide id> opens one guide, so it can be sent to a guide or a teacher
  | { name: 'team'; token: string }
  | { name: 'transfer'; token: string } // ws-ops
  | { name: 'staff'; id: string }
  | { name: 'screen'; slug: string }
  | { name: 'control' }
  | { name: 'emergency' }
  | { name: 'pay'; orderId?: string }
  | { name: 'pricing' }
  | { name: 'features' }
  | { name: 'terms'; at?: string }
  | { name: 'privacy' }
  | { name: 'accessibility' }
  | { name: 'schools'; remote?: boolean }
  | { name: 'purchases' } // ws-commerce
  | { name: 'account' }
  | { name: 'audience'; slug: string } // ws-commerce: /for/<slug> landing pages
  | { name: 'notfound' }
  // ---- ws-generator ----
  | { name: 'generator' }
  | { name: 'pack'; id: string }
  | { name: 'duplicate'; id: string }
  // ---- ws-schools ----
  | { name: 'teach'; id: string }
  | { name: 'claim'; slug: string }
  | { name: 'claudeConnect'; authorizationId?: string } // ws-mcp: OAuth consent for the Claude connector
  // ---- ws-city ----
  | { name: 'cityHub' }
  | { name: 'cityManage'; id: string }
  | { name: 'cityJoin'; code?: string }
  | { name: 'cityView'; slug: string }
  | { name: 'cityScreen'; slug: string }
  // ---- GiveMitz Live (quizzes) ----
  | { name: 'quiz'; code: string }
  | { name: 'quizJoin' }
  | { name: 'quizHost'; campaignId: string; runId: string }
  | { name: 'quizScreen'; code: string; key?: string }

/** ws-commerce: landing page slugs are lowercase words joined by hyphens (src/content/audiences.ts). */
const AUDIENCE_SLUG = /^[a-z]+(?:-[a-z]+){0,4}$/

export function parse(hash: string): Route {
  if (!hash.startsWith('#/')) return { name: 'home' }
  let parts = hash.slice(2).split('?')[0].split('/')
  // a cut or mistyped link can hold a broken % code ("#/c/%E0%A4%A"): that is a page we do not have, never a crash
  try { parts = parts.map(decodeURIComponent) } catch { return { name: 'notfound' } }
  const [a, b, c, d] = parts
  switch (a) {
    case '': return { name: 'home' }
    case 'start': return { name: 'start' }
    case 'branches': return { name: 'branches' }
    case 'login': return { name: 'login' }
    case 'reset': return { name: 'reset' }
    case 'campaigns': return { name: 'campaigns' }
    case 'dashboard': return { name: 'dashboard', id: b || undefined, tab: c || undefined, sub: d || undefined }
    case 'c': return b && c === 'g' && d ? { name: 'group', slug: b, group: d } : b && c === 'tv' ? { name: 'screen', slug: b } : b ? { name: 'campaign', slug: b } : { name: 'notfound' }
    case 'help': return b ? { name: 'help', guide: b } : { name: 'help' }
    case 'control': return { name: 'control' }
    case 'emergency': return { name: 'emergency' }
    case 'team': return b ? { name: 'team', token: b } : { name: 'notfound' }
    case 'transfer': return b ? { name: 'transfer', token: b } : { name: 'notfound' } // ws-ops
    case 'staff': return b ? { name: 'staff', id: b } : { name: 'notfound' }
    case 'pay': return { name: 'pay', orderId: b || undefined }
    case 'pricing': return { name: 'pricing' }
    case 'features': return { name: 'features' }
    case 'terms': return b ? { name: 'terms', at: b } : { name: 'terms' }
    case 'privacy': return { name: 'privacy' }
    case 'accessibility': return { name: 'accessibility' }
    case 'schools': return b === 'remote' ? { name: 'schools', remote: true } : { name: 'schools' }
    // ---- ws-generator ----
    case 'new': return { name: 'generator' }
    case 'pack': return b ? { name: 'pack', id: b } : { name: 'notfound' }
    case 'duplicate': return b ? { name: 'duplicate', id: b } : { name: 'notfound' }
    case 'account': return { name: 'account' }
    case 'purchases': return { name: 'purchases' } // ws-commerce
    case 'for': return b && AUDIENCE_SLUG.test(b) ? { name: 'audience', slug: b } : { name: 'notfound' } // ws-commerce
    case 'teach': return b ? { name: 'teach', id: b } : { name: 'notfound' } // ws-schools
    case 'claim': return b ? { name: 'claim', slug: b } : { name: 'notfound' } // ws-schools
    case 'connect': return b === 'claude' && (!c || /^[A-Za-z0-9_-]{8,200}$/.test(c)) ? { name: 'claudeConnect', authorizationId: c || undefined } : { name: 'notfound' } // ws-mcp
    // ---- ws-city: organiser hub / one city, the unit owner's join page, the public board and its TV screen ----
    case 'city': return b ? (/^[0-9a-z-]{1,60}$/i.test(b) ? { name: 'cityManage', id: b } : { name: 'notfound' }) : { name: 'cityHub' }
    case 'city-join': return b ? (/^[A-Za-z0-9-]{4,40}$/.test(b) ? { name: 'cityJoin', code: b } : { name: 'notfound' }) : { name: 'cityJoin' }
    case 'cv': return b && /^city-[a-z0-9]{10}$/.test(b) ? (c === 'tv' ? { name: 'cityScreen', slug: b } : { name: 'cityView', slug: b }) : { name: 'notfound' }
    // ---- GiveMitz Live: player link (#/q/<code>), host control room, projector screen ----
    case 'q': return !b ? { name: 'quizJoin' } : /^[1-9][0-9]{5}$/.test(b) ? { name: 'quiz', code: b } : { name: 'notfound' }
    case 'host': return b && c ? { name: 'quizHost', campaignId: b, runId: c } : { name: 'notfound' }
    case 'qtv': return b && /^[1-9][0-9]{5}$/.test(b) ? { name: 'quizScreen', code: b, ...(c && /^[\w-]{24}$/.test(c) ? { key: c } : {}) } : { name: 'notfound' }
    default: return { name: 'notfound' }
  }
}

/** A real path (/c/<slug>, served with its own head tags for search engines) opens the same page as the hash route. */
export const currentHash = () => initialHash()
const initialHash = () => {
  const h = window.location.hash
  if (h.startsWith('#/')) return h
  // ws-mcp: Supabase Auth sends the OAuth consent step to the Authorization Path with ?authorization_id=… (see docs/OWNER_STEPS_HE.md)
  const az = new URLSearchParams(window.location.search).get('authorization_id')
  if (az && /^[A-Za-z0-9_-]{8,200}$/.test(az)) return `#/connect/claude/${az}`
  // /c/<slug>, /for/<slug>/, /pricing/ …: real addresses with their own head tags (src/lib/paths.ts)
  return readPath(window.location.pathname)?.hash ?? h
}

export function useRoute() {
  const [r, setR] = useState(() => parse(initialHash()))
  useEffect(() => {
    if (window.location.hash.startsWith('#/')) settlePath()
    const on = () => {
      // a link to '#' or to '#part' goes to the home page, also from /pricing/; an empty address here is Back to such a page
      const next = parse(window.location.hash || window.location.href.endsWith('#') ? window.location.hash : initialHash())
      settlePath()
      setR((prev) => {
        if (next.name !== 'home' || prev.name !== 'home') window.scrollTo(0, 0)
        return next
      })
    }
    // Back and Forward between /pricing/ and '#/…' change the path, and then the browser sends no hashchange
    let path = window.location.pathname
    const moved = () => { if (window.location.pathname !== path) { path = window.location.pathname; on() } }
    const hash = () => { document.documentElement.classList.add('is-in'); on(); path = window.location.pathname }
    window.addEventListener('hashchange', hash)
    window.addEventListener('popstate', moved)
    return () => { window.removeEventListener('hashchange', hash); window.removeEventListener('popstate', moved) }
  }, [])
  return r
}

export const go = (h: string) => { window.location.hash = h }
/**
 * Public base for share links and QR: the approved origin from the deployment config (never guessed),
 * otherwise this app's own address. Hash routes open directly and survive refresh on static hosting.
 */
const publicBase = () => (LIVE?.publicOrigin ? `${LIVE.publicOrigin}/` : `${location.origin}${siteRoot()}`)
/** With the approved address a campaign has a path of its own, so WhatsApp and Google show its name and picture (functions/c). */
const campaignBase = () => (LIVE?.publicOrigin ? `${LIVE.publicOrigin}/c/` : `${publicBase()}#/c/`)

export const link = {
  /** the app's own address, before the '#' */
  base: publicBase,
  campaign: (slug: string) => `#/c/${slug}`,
  group: (slug: string, groupId: string) => `#/c/${slug}/g/${groupId}`,
  /** Big screen for events (projector / TV). */
  screen: (slug: string) => `#/c/${slug}/tv`,
  dashboard: (id: string, tab?: string) => `#/dashboard/${id}${tab ? `/${tab}` : ''}`,
  /** Full shareable URL of a campaign (or of one group inside it). */
  /** the visible prefix of a share link (host + route), e.g. "givemitz-staging.pages.dev/#/c/" — from the same base as shareUrl */
  sharePrefix: () => campaignBase().replace(/^https?:\/\//, ''),
  shareUrl: (slug: string, groupId?: string) => `${campaignBase()}${slug}${groupId ? `/g/${groupId}` : ''}`,
  /** The same URL without the protocol, for display. */
  publicUrl: (slug: string) => `${campaignBase()}${slug}`.replace(/^https?:\/\//, ''),
  quiz: (code: string) => `#/q/${code}`,
  quizUrl: (code: string) => `${publicBase()}#/q${code ? `/${code}` : ''}`,
  quizHost: (campaignId: string, runId: string) => `#/host/${campaignId}/${runId}`,
  /** key: from the host's room only; without it the screen shows characters without names */
  quizScreen: (code: string, key?: string) => `#/qtv/${code}${key ? `/${key}` : ''}`,
}
