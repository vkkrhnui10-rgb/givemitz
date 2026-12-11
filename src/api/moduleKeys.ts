/** Device-storage keys of the live modules (no secrets: request ids and this device's own right/wrong result). */
export const quizReqKey = (cid: string, pid: string, tid: string) => `gm:live:quiz:v1:${cid}:${pid}:${tid}`.toLowerCase()
export const quizDoneKey = (cid: string, pid: string, tid: string) => `gm:live:quiz-done:v1:${cid}:${pid}:${tid}`.toLowerCase()
export const shopReqKey = (cid: string, pid: string, item: string, v: number) => `gm:live:shop:v1:${cid}:${pid}:${item}:${v}`.toLowerCase()

/** This device's settled quiz result (right/wrong only), or null. Synchronous: it reads device storage only. */
export function readQuizDone(local: Storage, cid: string, pid: string, tid: string): { correct: boolean } | null {
  try { const v = JSON.parse(local.getItem(quizDoneKey(cid, pid, tid)) ?? 'null'); return v && typeof v.correct === 'boolean' ? { correct: v.correct } : null } catch { return null }
}
