#!/usr/bin/env node
// דוח רישיונות של התלויות (חלק ה של משימת הסיום). קורא רק את package-lock.json, בלי רשת.
// מדפיס טבלת Markdown בעברית: תלויות ייצור (נכנסות לאתר) ותלויות פיתוח לפי רישיון.
// נכשל (exit 1) רק אם לתלות ייצור אין רישיון, או שהרישיון שלה לא ברשימת המותרים (למשל GPL, AGPL, LGPL, SSPL).
// הערה: גופני המותג Bingo ו-Polin אינם תלויות npm; הם נבדקים ב-scripts/check-font-licence.mjs.
// שימוש: node scripts/security/license-report.mjs [package-lock.json ...]
import { readFileSync } from 'node:fs'

const ALLOWED = new Set(['MIT', 'ISC', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', '0BSD', 'OFL-1.1', 'BlueOak-1.0.0', 'Python-2.0', 'MPL-2.0', 'Zlib', 'CC0-1.0', 'Unlicense'])
const ok = (l) => typeof l === 'string' && l.replace(/[()]/g, '').split(/\s+(?:AND|OR)\s+/).every((x) => ALLOWED.has(x.trim()))

const files = process.argv.slice(2).length ? process.argv.slice(2) : ['package-lock.json']
let failed = 0
for (const file of files) {
  const pk = JSON.parse(readFileSync(file, 'utf8')).packages ?? {}
  const rows = Object.entries(pk).filter(([k]) => k).map(([k, v]) => ({ name: k.replace(/^.*node_modules\//, ''), version: v.version, license: v.license ?? null, prod: !v.dev, optional: !!v.optional }))
  const prod = rows.filter((r) => r.prod)
  const bad = prod.filter((r) => !ok(r.license))
  const devBad = rows.filter((r) => !r.prod && !ok(r.license))
  const count = (list) => Object.entries(list.reduce((a, r) => ({ ...a, [r.license ?? 'לא ידוע']: (a[r.license ?? 'לא ידוע'] ?? 0) + 1 }), {})).sort((a, b) => b[1] - a[1])
  console.log(`## ${file}\n`)
  console.log(`סה"כ ${rows.length} חבילות בקובץ הנעילה (כולל חבילות אופציונליות לכל מערכות ההפעלה), ${prod.length} מהן תלויות ייצור.\n`)
  console.log('### תלויות ייצור (נכנסות לבנייה)\n\n| חבילה | גרסה | רישיון | תקין |\n|---|---|---|---|')
  for (const r of prod) console.log(`| ${r.name} | ${r.version} | ${r.license ?? 'לא ידוע'} | ${ok(r.license) ? 'כן' : '**לא**'} |`)
  console.log('\n### כל החבילות לפי רישיון\n\n| רישיון | חבילות |\n|---|---|')
  for (const [l, n] of count(rows)) console.log(`| ${l} | ${n} |`)
  console.log(`\nתלויות ייצור עם רישיון בעייתי: ${bad.length}. תלויות פיתוח עם רישיון שלא ברשימה: ${devBad.length}${devBad.length ? ' (' + devBad.map((r) => `${r.name} ${r.license}`).join(', ') + ')' : ''}.\n`)
  failed += bad.length
}
console.log(failed ? `FAIL: ${failed} תלויות ייצור עם רישיון חסר או לא מותר` : 'PASS: לכל תלויות הייצור יש רישיון מותר')
process.exit(failed ? 1 : 0)
