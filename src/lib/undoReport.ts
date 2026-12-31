/**
 * Taking back a report that was already approved: the points go down through the server's one correction path
 * (admin-adjust-score, audited), like a teacher's undone mark. The request id is made from the report's own id, so one
 * report is taken back once, whoever asks and from whichever device. The report itself stays in the list as it was.
 */
export async function undoRequestId(reportId: string): Promise<string> {
  const b = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`givemitz:undo-report:${reportId.toLowerCase()}`))).slice(0, 16)
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}
const key = (cid: string) => `gm:undone:v1:${cid}`
export function undone(cid: string): string[] { try { const x = JSON.parse(localStorage.getItem(key(cid)) ?? '[]'); return Array.isArray(x) ? x.filter((i) => typeof i === 'string') : [] } catch { return [] } }
export function markUndone(cid: string, id: string): string[] { const l = [...new Set([...undone(cid), id])].slice(-500); try { localStorage.setItem(key(cid), JSON.stringify(l)) } catch { /* shown until the page is loaded again */ } return l }
