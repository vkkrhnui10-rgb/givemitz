// סיכום קצר של הריצה (results.json של Playwright) לסיכום הג'וב ב-GitHub: בדיקה, פרויקט, תוצאה, ושגיאה ראשונה.
import { readFileSync } from 'node:fs'
const r = JSON.parse(readFileSync(new URL('./results.json', import.meta.url)))
const rows = []
const walk = (s, path) => {
  for (const c of s.suites ?? []) walk(c, [...path, c.title])
  for (const sp of s.specs ?? []) for (const t of sp.tests) {
    const last = t.results.at(-1) ?? {}
    const err = (last.errors?.[0]?.message ?? '').replace(/\x1b\[[0-9;]*m/g, '').split('\n').slice(0, 4).join(' ').slice(0, 400)
    rows.push(`| ${sp.title} | ${t.projectName} | ${last.status ?? t.status} | ${Math.round((last.duration ?? 0) / 1000)}s | ${err.replace(/\|/g, '/')} |`)
  }
}
walk(r, [])
console.log(`## מסעות מול המערכת המקומית\n\nעברו: ${r.stats.expected} · נכשלו: ${r.stats.unexpected} · דולגו: ${r.stats.skipped}\n\n| בדיקה | פרויקט | תוצאה | זמן | שגיאה |\n|---|---|---|---|---|\n${rows.join('\n')}`)
