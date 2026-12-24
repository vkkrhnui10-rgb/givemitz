// עזרים בלי תלות (לבדיקות ב-vitest): האם כתובת המסד מקומית, ואחוזונים.

const LOCAL = new Set(['127.0.0.1', 'localhost', '::1'])
/** מבחני העומס רצים רק על מסד זמני במחשב הזה: 127.0.0.1, localhost, ::1 או socket (נתיב שמתחיל ב-/). */
export function isLocalHost(host) {
  return typeof host === 'string' && (LOCAL.has(host.toLowerCase()) || host.startsWith('/'))
}

/** אחוזון בשיטת nearest-rank: p50, p95, p99 של זמני תגובה במילישניות. */
export function pct(times, p) {
  if (!times.length) return null
  const s = [...times].sort((a, b) => a - b)
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))]
}

/** המערכת המקומית המלאה (scripts/stack): השער המדומה gmlocal0…0.supabase.co או https://localhost. כל כתובת אחרת נדחית. */
export function isLocalStackUrl(url) {
  let u; try { u = new URL(url) } catch { return false }
  return u.protocol === 'https:' && !u.username && !u.password && (u.hostname === 'localhost' || /^gmlocal0{13}\.supabase\.co$/.test(u.hostname))
}
