#!/usr/bin/env node
// דוח משקל הבנייה (חלק ד של משימת הסיום). בונה פעם אחת את גרסת ההדגמה לתיקייה זמנית, בלי רשת ובלי סודות,
// ומדפיס בעברית: 10 הקבצים הגדולים בבנייה, ומה נטען בפועל במסך הבית, בדף הקמפיין ובדשבורד.
// "נטען" = index.html, הסקריפט הראשי וכל מה שהוא מייבא סטטית, ה-CSS שלהם, הגופן שמוגדר כ-preload,
// ואחר כך הצ'אנק של המסך וכל מה שהוא מייבא סטטית (מה שלא נטען כבר). גדלים: גולמי ו-gzip רמה 9.
// שימוש: node scripts/perf/build-weight.mjs [--json out.json] [--keep dir]
//   --json  כותב גם JSON (משמש את בדיקת העומס loadtest/read-campaign.js כרשימת קבצים לכל מסך)
//   --keep  משאיר את הבנייה בתיקייה הזו במקום למחוק אותה (לשרת ה-CDN המדומה)
import { build } from 'vite'
import { gzipSync } from 'node:zlib'
import { mkdtempSync, rmSync, readdirSync, statSync, readFileSync, writeFileSync, cpSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'

const root = new URL('../..', import.meta.url).pathname
const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null }
const out = mkdtempSync(join(tmpdir(), 'gm-weight-'))
let bundle = null
const spy = { name: 'build-weight', enforce: 'post', generateBundle(_o, b) { bundle = b } }
// מצב הדגמה: בלי כתובת Supabase. משתני VITE_GM_* מהסביבה מתאפסים כדי שהבנייה לא תפנה לשרת.
for (const k of Object.keys(process.env)) if (k.startsWith('VITE_GM_')) delete process.env[k]
await build({ root, configFile: join(root, 'vite.config.ts'), logLevel: 'silent', plugins: [spy], build: { outDir: out, emptyOutDir: true } })

const TEXT = /\.(js|css|html|json|svg|webmanifest|txt|xml)$/i
const files = []
const walk = (d) => { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else files.push(p) } }
walk(out)
const info = new Map(files.map((p) => { const b = readFileSync(p); const rel = relative(out, p); return [rel, { file: rel, raw: b.length, gz: TEXT.test(p) ? gzipSync(b, { level: 9 }).length : b.length }] }))
const top = [...info.values()].sort((a, b) => b.raw - a.raw).slice(0, 10)

const chunks = Object.values(bundle).filter((c) => c.type === 'chunk')
const entry = chunks.find((c) => c.isEntry)
const closure = (start, seen = new Set()) => { for (const f of start) if (!seen.has(f)) { seen.add(f); const c = bundle[f]; if (c?.type === 'chunk') closure(c.imports, seen) } return seen }
const css = (js) => [...new Set(js.flatMap((f) => [...(bundle[f]?.viteMetadata?.importedCss ?? [])]))]
const sizeOf = (list) => list.reduce((a, f) => { const s = info.get(f) ?? { raw: 0, gz: 0 }; return { raw: a.raw + s.raw, gz: a.gz + s.gz } }, { raw: 0, gz: 0 })
const html = readFileSync(join(out, 'index.html'), 'utf8')
const preloads = [...html.matchAll(/<link rel="preload" href="\.\/([^"]+)"/g)].map((m) => m[1])
const firstJs = [...closure([entry.fileName])]
const first = { html: ['index.html'], js: firstJs, css: css(firstJs), preload: preloads }
// מוצאים את הצ'אנק שמכיל את קובץ המסך (גם כשאין לו facade, כמו בדף הקמפיין שחולק עם דף הקבוצה).
const pageChunk = (re) => chunks.find((c) => c.facadeModuleId && re.test(c.facadeModuleId)) ?? chunks.find((c) => Object.keys(c.modules).some((m) => re.test(m)))
const ROUTES = { home: ['מסך הבית', /\/src\/pages\/home\/HomePage\.tsx$/], campaign: ['דף הקמפיין', /\/src\/pages\/campaign\/CampaignPage\.tsx$/], dashboard: ['הדשבורד', /\/src\/pages\/dashboard\/DashboardPage\.tsx$/] }
const routes = {}
for (const [k, [label, re]] of Object.entries(ROUTES)) {
  const c = pageChunk(re)
  const js = c ? [...closure([c.fileName])].filter((f) => !first.js.includes(f)) : []
  const rcss = css(js).filter((f) => !first.css.includes(f))
  const mods = c ? Object.entries(c.modules).map(([id, m]) => ({ id: id.replace(root, '').replace(/^.*node_modules\//, 'npm:'), bytes: m.renderedLength })).sort((a, b) => b.bytes - a.bytes).slice(0, 8) : []
  const facade = !!(c && c.facadeModuleId && re.test(c.facadeModuleId))
  routes[k] = { label, chunk: c?.fileName ?? null, facade, js, css: rcss, files: [...first.html, ...first.js, ...first.css, ...first.preload, ...js, ...rcss], firstLoad: sizeOf([...first.html, ...first.js, ...first.css, ...first.preload]), route: sizeOf([...js, ...rcss]), topModules: mods }
}
const entryMods = Object.entries(entry.modules).map(([id, m]) => ({ id: id.replace(root, '').replace(/^.*node_modules\//, 'npm:'), bytes: m.renderedLength })).sort((a, b) => b.bytes - a.bytes).slice(0, 8)
const all = { js: sizeOf(chunks.map((c) => c.fileName)), files: files.length, total: sizeOf([...info.keys()]) }
const report = { builtAt: new Date().toISOString(), mode: 'demo', top, first: { ...first, size: sizeOf([...first.html, ...first.js, ...first.css, ...first.preload]) }, entryMods, routes, all }

const kb = (n) => (n / 1024).toFixed(1)
const L = []
L.push('### 10 הקבצים הגדולים בבנייה (גרסת ההדגמה)\n', '| # | קובץ | גולמי KB | gzip KB |', '|---|---|---|---|')
top.forEach((f, i) => L.push(`| ${i + 1} | \`${f.file}\` | ${kb(f.raw)} | ${TEXT.test(f.file) ? kb(f.gz) : '(דחוס כבר)'} |`))
L.push('', `סה"כ: ${all.files} קבצים, ${kb(all.total.raw)} KB. כל ה-JavaScript: ${kb(all.js.raw)} KB, ${kb(all.js.gz)} KB ב-gzip.`, '')
L.push('### מה נטען בכל מסך\n', '| מסך | טעינה ראשונה (משותפת) KB gzip | קבצי המסך KB gzip | סה"כ KB gzip | סה"כ גולמי KB | קבצים |', '|---|---|---|---|---|---|')
for (const r of Object.values(routes)) L.push(`| ${r.label} | ${kb(r.firstLoad.gz)} | ${kb(r.route.gz)} | ${kb(r.firstLoad.gz + r.route.gz)} | ${kb(r.firstLoad.raw + r.route.raw)} | ${r.files.length} |`)
L.push('', `הטעינה הראשונה: index.html, ${first.js.length} קובצי JS, ${first.css.length} קובצי CSS ו-${first.preload.length} גופן ב-preload (${first.preload.join(', ') || 'אין'}).`, '')
L.push('המודולים הגדולים בסקריפט הראשי:\n', '| בתים | מודול |', '|---|---|')
for (const m of entryMods) L.push(`| ${m.bytes} | \`${m.id}\` |`)
for (const r of Object.values(routes)) {
  L.push('', `**${r.label}:** הצ'אנק \`${r.chunk ?? 'לא נמצא'}\`${r.facade ? '' : ' (בלי facade: המסך חולק לצ\'אנק משותף)'}. ${r.js.length} קובצי JS ו-${r.css.length} קובצי CSS מעבר לטעינה הראשונה.`, '', '| בתים | מודול בצ\'אנק המסך |', '|---|---|')
  for (const m of r.topModules) L.push(`| ${m.bytes} | \`${m.id}\` |`)
}
console.log(L.join('\n'))
if (arg('--json')) writeFileSync(arg('--json'), JSON.stringify(report, null, 1))
if (arg('--keep')) { rmSync(arg('--keep'), { recursive: true, force: true }); cpSync(out, arg('--keep'), { recursive: true }) }
rmSync(out, { recursive: true, force: true })
