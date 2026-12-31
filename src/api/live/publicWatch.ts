/**
 * The public page's data: one shared subscription per slug to the published snapshot file. It lives apart from the live
 * adapter so that a phone opening a campaign link gets the page from a few KB, before the sign-in client and the
 * organiser code (90 KB) are here. The adapter is given this same object, so there is one client and one request.
 */
import { createPublicSnapshotClient, snapshotFinishState } from 'gm/integration/public-snapshot-client.mjs'
import type { PublicView } from '../contracts'
import { fromSnapshotV2 } from './mappers'
import { revalidating } from './snapshotFreshness'

export interface PublicWatch {
  watch(slug: string, listener: (v: PublicView) => void): () => void
  dispose(): void
}

type Early = { url: string; at: number; res: Promise<Response | null> }
/** index.html already asked for this file while the code was on its way (vite.config.ts): its answer is used once, then every read is a normal one. */
export function withEarly(net: typeof fetch, box: { gmEarly?: Early } = globalThis as never): typeof fetch {
  return async (input, init) => {
    const early = box.gmEarly
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (early?.url === url) {
      delete box.gmEarly
      const res = Date.now() - early.at < 15_000 ? await early.res : null
      init?.signal?.throwIfAborted()
      if (res) return res
    }
    return net(input, init)
  }
}

/** Supabase Storage answers a file that is not there with 400 and {"statusCode":"404"} in the body. To the page that is a 404: the link is not valid. */
export function storage404(net: typeof fetch): typeof fetch {
  return async (input, init) => {
    const res = await net(input, init)
    if (res.status !== 400) return res
    const text = await res.text()
    let gone = false
    try { gone = String(JSON.parse(text)?.statusCode) === '404' } catch { /* another kind of 400 */ }
    return new Response(text, { status: gone ? 404 : 400 })
  }
}

export function createPublicWatch(projectUrl: string, fetchImpl: typeof fetch = globalThis.fetch.bind(globalThis)): PublicWatch {
  const client = createPublicSnapshotClient({ projectUrl, fetchImpl: storage404(withEarly(revalidating(fetchImpl))) })
  return {
    watch(slug, listener) {
      if (!/^[a-z0-9-]{6,100}$/.test(slug)) { listener({ status: 'unavailable', code: 'NOT_AVAILABLE' }); return () => {} }
      return client.subscribe(slug, (s) => {
        if (s.status === 'loading') return listener({ status: 'loading' })
        if (s.status !== 'ready') return listener({ status: 'unavailable', code: s.code ?? 'TEMPORARY' })
        const { campaign, snapshot, features } = fromSnapshotV2(s.data)
        const fin = snapshotFinishState(s.data)
        listener({ status: 'ready', campaign, snapshot, features, generatedAt: snapshot.generatedAt, delayed: fin.delayed, provisional: fin.resultsProvisional && (s.data as { campaign?: { results_certified?: unknown } }).campaign?.results_certified !== true })
      })
    },
    dispose: () => client.dispose(),
  }
}
