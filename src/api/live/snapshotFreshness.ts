/**
 * The published campaign snapshot is a public file the browser keeps for up to 90 s (cache-control from snapshot-publisher).
 * That is right for the public page, but an organiser who just approved a report must see the new numbers: for a short
 * window after such a write, snapshot reads ask the server again (with the ETag, so an unchanged file is a cheap 304).
 */
let freshUntil = 0
export function revalidateSnapshots(ms = 120_000, now = Date.now()) { freshUntil = Math.max(freshUntil, now + ms) }
export function revalidating(net: typeof fetch, now: () => number = Date.now): typeof fetch {
  return (input, init) => net(input, now() < freshUntil ? { ...init, cache: 'no-cache' } : init)
}
