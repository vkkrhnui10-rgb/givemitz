/**
 * A copy of the design being edited, kept on this device only, so a phone that reloads the page (or a closed tab)
 * does not lose work. It holds no numbers (they are server facts) and goes away when the design is saved or the
 * person chooses to leave without saving.
 */
import { validateDocument } from 'gm/studio/editor-model.mjs'
import { validatePro } from 'gm/studio/pro-model.mjs'
import type { StudioDoc } from '../../../domain/studio'

export interface Autosave { at: string; meta: { id: string; version: number; name: string }; doc: StudioDoc }
const KEY = (cid: string) => `givemitz:studio-autosave:${cid}`

export function writeAutosave(cid: string, a: Autosave): boolean {
  try { localStorage.setItem(KEY(cid), JSON.stringify(a)); return true } catch { return false }
}
export function readAutosave(cid: string): Autosave | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY(cid)) ?? 'null') as Autosave | null
    if (!v || typeof v.at !== 'string' || !v.meta || typeof v.meta.id !== 'string' || typeof v.meta.name !== 'string' || !Number.isInteger(v.meta.version)) return null
    const doc: StudioDoc = v.doc?.schema === 2 ? validatePro(v.doc) : validateDocument(v.doc)
    return { at: v.at, meta: { id: v.meta.id, version: v.meta.version, name: v.meta.name.slice(0, 100) }, doc }
  } catch { return null }
}
/** Clears the copy, but only when it is of this design (another design's unsaved copy stays). */
export function clearAutosave(cid: string, id?: string) {
  try { if (!id || readAutosave(cid)?.meta.id === id) localStorage.removeItem(KEY(cid)) } catch { /* ignore */ }
}
