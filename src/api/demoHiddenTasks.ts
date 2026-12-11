/**
 * ws-fixes (review P2-R1-04/-05, demo side): a hidden bonus task of the DEMO boxes store (src/api/demoBoxes.ts, same key) behaves
 * as on the server: nobody sees or reports it until their OWN box that unlocks it was opened; a copy or a template never turns it
 * into an ordinary task. Reads localStorage only (no import of the demo boxes module, so the entry chunk does not grow).
 */
type Stored = { hidden?: unknown; grants?: { profileId?: unknown; state?: unknown; content?: { kind?: unknown; missionId?: unknown }[] }[] }
const readStore = (cid: string): Stored | null => {
  try { const v = JSON.parse(localStorage.getItem(`givemitz:demo:boxes:v1:${cid}`) ?? 'null'); return v && typeof v === 'object' ? (v as Stored) : null } catch { return null }
}
export function demoHiddenTaskIds(cid: string): Set<string> {
  const s = readStore(cid)
  return new Set(Array.isArray(s?.hidden) ? s!.hidden.map(String) : [])
}
/** True when this participant opened a box of their own that unlocks the task. */
export function demoTaskUnlocked(cid: string, profileId: string, taskId: string): boolean {
  const s = readStore(cid)
  return Array.isArray(s?.grants) && s!.grants.some((g) => g.profileId === profileId && g.state === 'opened' && Array.isArray(g.content)
    && g.content.some((x) => x?.kind === 'unlock_mission' && x.missionId === taskId))
}
