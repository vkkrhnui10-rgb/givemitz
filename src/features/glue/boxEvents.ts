/** ws-glue: a tiny change signal between the boxes panel (opening a box) and the campaign page (teaser, bonus tasks). */
const listeners = new Set<() => void>()
export function notifyBoxesChanged() { for (const f of [...listeners]) f() }
export function onBoxesChanged(f: () => void): () => void { listeners.add(f); return () => { listeners.delete(f) } }
