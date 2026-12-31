/**
 * A press on a link takes about a tenth of a second, and a finger or a mouse is on it before that: the page it leads to
 * starts loading then, so most of the time there is nothing to wait for. Same chunks as the lazy routes in App.tsx.
 */
import { parse, type Route } from './router'
const PAGES: Partial<Record<Route['name'], () => Promise<unknown>>> = {
  home: () => import('../pages/home/HomePage'), pricing: () => import('../pages/launch/PricingPage'), features: () => import('../pages/launch/FeaturesPage'), schools: () => import('../pages/launch/SchoolsPage'),
  branches: () => import('../pages/branches/BranchesPage'), start: () => import('../pages/start/StartPage'), campaign: () => import('../pages/campaign/CampaignPage'), campaigns: () => import('../pages/misc/CampaignsPage'),
  dashboard: () => import('../pages/dashboard/DashboardPage'), terms: () => import('../pages/launch/LegalPage'), privacy: () => import('../pages/launch/LegalPage'), accessibility: () => import('../pages/launch/LegalPage'),
  audience: () => import('../pages/launch/AudiencePage'),
}
const asked = new Set<string>()
export function warm(hash: string) {
  const name = parse(hash).name
  if (asked.has(name) || !PAGES[name]) return
  asked.add(name)
  PAGES[name]!().catch(() => asked.delete(name)) // no connection: the press itself will ask again
}
export function watchLinks(d: Document = document) {
  const on = (e: Event) => { const h = (e.target as Element | null)?.closest?.('a[href^="#"]')?.getAttribute('href'); if (h && (h === '#' || h.startsWith('#/'))) warm(h) }
  for (const t of ['pointerover', 'touchstart', 'focusin']) d.addEventListener(t, on, { passive: true })
}
