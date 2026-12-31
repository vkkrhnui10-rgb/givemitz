/**
 * Real addresses for the public pages. The app moves between screens after the '#', which search engines and link
 * previews do not see, so every public page also has a path of its own: /pricing/, /for/<slug>/, /c/<slug>. The build
 * writes a file for each (scripts/marketing-pages.ts, scripts/prerender.mjs); here is how the app reads such an address.
 */
import { PAGE_NAMES } from '../content/pages.ts'
const PATH = new RegExp(`^(.*?/)(?:(${PAGE_NAMES.join('|')})|for/([a-z-]{3,40})|c/([a-z0-9-]{1,100})(?:/g/([A-Za-z0-9_-]{1,64}))?)/?(?:index\\.html)?$`)

/** The screen a path stands for, and the folder the app itself lives in. null = the path is the app's own (home). */
export function readPath(pathname: string): { hash: string; root: string } | null {
  const m = PATH.exec(pathname)
  if (!m) return null
  const hash = m[2] ? `#/${m[2]}` : m[3] ? `#/for/${m[3]}` : m[5] ? `#/c/${m[4]}/g/${m[5]}` : `#/c/${m[4]}`
  return { hash, root: m[1] }
}
export const siteRoot = (pathname: string = location.pathname) => readPath(pathname)?.root ?? pathname

/** After a move inside the app the old path must not stay in front of the new '#'. */
export function settlePath(l: Location = location, h: History = history): void {
  const at = readPath(l.pathname)
  if (at && (l.hash || l.href.endsWith('#'))) h.replaceState(h.state, '', at.root + l.hash)
}

/** The real address of an in-app link, for the pages written at build time. */
export function pathOf(hash: string): string {
  if (hash === '#' || hash === '#/') return '/'
  const m = /^#\/((?:for\/)?[a-z-]+)$/.exec(hash)
  return m && readPath(`/${m[1]}/`) ? `/${m[1]}/` : `/${hash}`
}
