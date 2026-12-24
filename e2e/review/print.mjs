// מדפיס את צילומי סקירת העיצוב ליומן הג'וב (base64 בין סימנים), כי את ה-artifact לא תמיד אפשר להוריד.
// שימוש: node e2e/review/print.mjs [תיקייה]. רק כשמבקשים (GM_PRINT_SHOTS=1).
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'
const dir = process.argv[2] ?? join(new URL('.', import.meta.url).pathname, '..', 'review-out')
if (process.env.GM_PRINT_SHOTS !== '1' || !existsSync(dir)) process.exit(0)
for (const f of readdirSync(dir).sort()) {
  const p = join(dir, f)
  if (f.endsWith('.json')) console.log(`@@J ${f} ${readFileSync(p, 'utf8')}`)
  else if (f.endsWith('.fail.txt')) console.log(`@@F ${f} ${readFileSync(p, 'utf8').replace(/\s+/g, ' ')}`)
  else if (f.endsWith('.jpg')) {
    const b = readFileSync(p).toString('base64')
    console.log(`@@B ${f}`)
    for (let i = 0; i < b.length; i += 60000) console.log(`@@L ${b.slice(i, i + 60000)}`)
    console.log('@@E')
  }
}
