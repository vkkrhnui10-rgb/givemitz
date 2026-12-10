/** Private personal goal: limits and the browser key (demo, and the live fallback while the server cannot store it). */
export const GOAL_MAX = 1_000_000
export const goalKey = (campaignId: string, profileId: string) => `givemitz:mygoal:${campaignId}:${profileId}`
export const validGoal = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 1 && n <= GOAL_MAX
export function readLocalGoal(campaignId: string, profileId: string): number | null {
  try { const n = Number(localStorage.getItem(goalKey(campaignId, profileId))); return validGoal(n) ? n : null } catch { return null }
}
export function writeLocalGoal(campaignId: string, profileId: string, goal: number | null) {
  try { if (goal) localStorage.setItem(goalKey(campaignId, profileId), String(goal)); else localStorage.removeItem(goalKey(campaignId, profileId)) } catch { /* ignore */ }
}
