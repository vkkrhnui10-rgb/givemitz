/**
 * The route preload map (vite.config.ts routePreload): for each main public route, the JS chunks and CSS that the route's
 * page needs beyond the entry. A page is found by the chunk that holds its source file: Rollup can put a page into a chunk
 * it shares with another page (CampaignPage and GroupPage), and such a chunk has no facadeModuleId, so looking only at the
 * facade left the campaign route with no preload at all (FINISH_REPORT P1).
 */
export type PreloadChunk = { type: 'chunk'; fileName: string; facadeModuleId: string | null; moduleIds?: string[]; imports: string[]; isEntry: boolean; viteMetadata?: { importedCss: Set<string> } }
export type PreloadBundle = Record<string, PreloadChunk | { type: 'asset'; fileName: string }>
export type RouteFiles = { js: string[]; css: string[] }

/** Source files of the routes the inline script preloads (matched on the normalised module id). */
export const ROUTE_PAGES: Record<string, RegExp> = {
  home: /\/src\/pages\/home\/HomePage\.tsx$/,
  campaign: /\/src\/pages\/campaign\/CampaignPage\.tsx$/,
  group: /\/src\/pages\/campaign\/GroupPage\.tsx$/,
  audience: /\/src\/pages\/launch\/AudiencePage\.tsx$/, // part 12: the /for/<slug>/ landing pages
}

export function preloadMap(bundle: PreloadBundle, pages: Record<string, RegExp> = ROUTE_PAGES): Record<string, RouteFiles | null> {
  const chunks = Object.values(bundle).filter((c): c is PreloadChunk => c.type === 'chunk')
  const entry = chunks.find((c) => c.isEntry)
  const out: Record<string, RouteFiles | null> = {}
  if (!entry) { for (const k of Object.keys(pages)) out[k] = null; return out }
  const closure = (start: string[], seen = new Set<string>()) => {
    for (const f of start) if (!seen.has(f)) { seen.add(f); const c = bundle[f]; if (c?.type === 'chunk') closure(c.imports, seen) }
    return seen
  }
  const loaded = closure([entry.fileName])
  const norm = (id: string) => id.replace(/\\/g, '/')
  for (const [key, re] of Object.entries(pages)) {
    const page = chunks.find((c) => c.facadeModuleId && re.test(norm(c.facadeModuleId)))
      ?? chunks.find((c) => !c.isEntry && (c.moduleIds ?? []).some((id) => re.test(norm(id))))
    if (!page) { out[key] = null; continue }
    const js = [...closure([page.fileName])].filter((f) => !loaded.has(f))
    const css = [...new Set(js.flatMap((f) => [...((bundle[f] as PreloadChunk).viteMetadata?.importedCss ?? [])]))]
    out[key] = js.length || css.length ? { js, css } : null
  }
  return out
}

/**
 * The text faces each route shows on its first screen, so they arrive with the CSS instead of after it: the text is
 * drawn once, in its own font, and nothing re-wraps (this was the home hero's 0.15 layout shift). The name
 * GiveMitz is on both pages, so the one Latin file it needs is here too.
 */
export const ROUTE_FONTS: Record<string, string[]> = {
  home: ['light', 'regular', 'semibold', 'bold', 'bold-latin'],
  campaign: ['regular', 'medium', 'semibold', 'bold', 'extrabold', 'condensedbold', 'condensedblack', 'regular-latin'],
  group: ['regular', 'semibold', 'bold', 'condensedblack'],
  audience: ['light', 'regular', 'semibold', 'bold', 'bold-latin'], // part 12: the faces it got before (as "home"), so nothing re-wraps
}
export function fontPreloads(files: string[], routes: Record<string, string[]> = ROUTE_FONTS): Record<string, string[]> {
  const face = (n: string) => files.find((f) => new RegExp(`(^|/)polin-${n.includes('-') ? n : `${n}-hebrew`}\\.[\\w.-]+\\.woff2$`).test(f))
  return Object.fromEntries(Object.entries(routes).map(([k, names]) => [k, names.map(face).filter((f): f is string => !!f)]))
}
