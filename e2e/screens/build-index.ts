import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * נבנה בסוף npm run e2e:shots: הדף e2e/shots/index.html, שמציג כל מסך בטלפון ובמחשב זה ליד זה,
 * עם הבעיות שנמצאו בו (גלילה לצדדים, טקסט באנגלית, בעיות נגישות, שגיאות בקונסול, כפתורים שאולי לא עושים כלום).
 */
type Shot = {
  id: string; title: string; group: string; project: string; file: string; url: string
  overflow: { overflow: boolean; scrollWidth: number; clientWidth: number; offenders: string[] }
  english: { text: string; where: string }[]
  dead: { name: string; tag: string; html: string }[]
  errors: string[]; external: string[]
  a11y: { rule: string; impact: string; help: string; count: number; targets: string[]; known: boolean }[]
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

function issues(s: Shot | undefined) {
  if (!s) return '<p class="miss">לא צולם</p>'
  const li: string[] = []
  if (s.overflow.overflow) li.push(`<li class="bad">גלילה לצדדים: רוחב ${s.overflow.scrollWidth} מול ${s.overflow.clientWidth}<br><small>${esc(s.overflow.offenders.join(', '))}</small></li>`)
  for (const a of s.a11y) li.push(`<li class="${a.impact === 'critical' || a.impact === 'serious' ? 'bad' : 'warn'}">נגישות (${esc(a.impact)}${a.known ? ', ידועה' : ''}): ${esc(a.rule)} × ${a.count}<br><small>${esc(a.help)}: ${esc(a.targets.join(' , '))}</small></li>`)
  if (s.english.length) li.push(`<li class="warn">טקסט באנגלית: ${s.english.map((e) => `<q>${esc(e.text)}</q>`).join(' ')}</li>`)
  if (s.dead.length) li.push(`<li class="warn">כפתורים שאולי לא עושים כלום: ${s.dead.map((d) => `<q>${esc(d.name || d.tag)}</q>`).join(' ')}</li>`)
  if (s.errors.length) li.push(`<li class="bad">שגיאות בקונסול: ${s.errors.map((e) => `<q>${esc(e)}</q>`).join(' ')}</li>`)
  if (s.external.length) li.push(`<li class="bad">בקשות החוצה (נחסמו): ${s.external.length}</li>`)
  return li.length ? `<ul>${li.join('')}</ul>` : '<p class="ok">לא נמצאו בעיות אוטומטיות</p>'
}

export default function buildIndex() {
  const dir = join(import.meta.dirname, '..', 'shots')
  const dataDir = join(dir, 'data')
  if (!existsSync(dataDir)) return
  const all: Shot[] = readdirSync(dataDir).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(join(dataDir, f), 'utf8')))
  const ids = [...new Set(all.map((s) => s.id))].sort()
  const get = (id: string, p: string) => all.find((s) => s.id === id && s.project === p)
  const rows = ids.map((id) => {
    const ph = get(id, 'phone'), dt = get(id, 'desktop')
    const title = (ph ?? dt)!.title
    const url = (ph ?? dt)!.url
    const img = (s: Shot | undefined, cls: string) => (s ? `<a href="${esc(s.file)}" target="_blank"><img class="${cls}" src="${esc(s.file)}" alt="${esc(s.title)} (${s.project === 'phone' ? 'טלפון' : 'מחשב'})" loading="lazy"></a>` : '<p class="miss">לא צולם</p>')
    return `<section id="${esc(id)}"><h2>${esc(title)} <code dir="ltr">${esc(url)}</code></h2>
<div class="pair"><figure><figcaption>טלפון 390</figcaption>${img(ph, 'ph')}${issues(ph)}</figure><figure><figcaption>מחשב 1440</figcaption>${img(dt, 'dt')}${issues(dt)}</figure></div></section>`
  })
  const toc = ids.map((id) => `<a href="#${esc(id)}">${esc((get(id, 'phone') ?? get(id, 'desktop'))!.title)}</a>`).join('')
  const html = `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>GiveMitz: צילומי מסך</title>
<style>body{font-family:system-ui,sans-serif;margin:0;background:#f4f4f5;color:#18181b}header{position:sticky;top:0;background:#fff;padding:12px 20px;border-bottom:1px solid #ddd;z-index:1}nav{display:flex;flex-wrap:wrap;gap:6px 14px;font-size:13px}nav a{color:#1d4ed8}section{background:#fff;margin:16px;padding:16px;border-radius:10px}h2{font-size:18px;margin:0 0 10px}h2 code{font-size:12px;color:#555}.pair{display:grid;grid-template-columns:auto 1fr;gap:20px;align-items:start}figure{margin:0}figcaption{font-weight:600;margin-bottom:6px}img{border:1px solid #ccc;display:block;max-height:1400px;object-fit:cover;object-position:top}img.ph{width:300px}img.dt{width:100%;max-width:900px}ul{font-size:13px;padding-inline-start:18px}li{margin:4px 0}.bad{color:#b91c1c}.warn{color:#92400e}.ok{color:#15803d;font-size:13px}.miss{color:#777}small{color:#555}q{background:#fef3c7}@media(max-width:800px){.pair{grid-template-columns:1fr}}</style></head>
<body><header><h1 style="margin:0 0 6px;font-size:20px">GiveMitz: צילומי מסך של גרסת ההדגמה (${ids.length} מסכים)</h1><nav>${toc}</nav></header>${rows.join('\n')}</body></html>`
  writeFileSync(join(dir, 'index.html'), html)
}
