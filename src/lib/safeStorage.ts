/**
 * Browser storage that is always there. Where the browser blocks it, even naming `localStorage` throws, and a full one throws on
 * writing: then the values live in memory until the page is closed, and the page works instead of crashing.
 */
function inMemory(): Storage {
  const m = new Map<string, string>()
  return { get length() { return m.size }, clear: () => m.clear(), getItem: (k) => m.get(k) ?? null, key: (i) => [...m.keys()][i] ?? null, removeItem: (k) => { m.delete(k) }, setItem: (k, v) => { m.set(k, String(v)) } }
}
const spare = { local: inMemory(), tab: inMemory() }
export const safeLocal = (): Storage => { try { return window.localStorage ?? spare.local } catch { return spare.local } }
export const safeTab = (): Storage => { try { return window.sessionStorage ?? spare.tab } catch { return spare.tab } }
