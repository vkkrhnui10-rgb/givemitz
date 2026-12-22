import { readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'

/** לפני כל ריצה של npm run e2e:shots: מוחקים צילומים ישנים, כדי שהדף לא יערבב ריצות.
 *  shots/baseline נשאר: אלה צילומי הבסיס השמורים בגיט (tests/13-visual-baseline.spec.ts). */
export default function clean() {
  const dir = join(import.meta.dirname, '..', 'shots')
  let names: string[] = []
  try { names = readdirSync(dir) } catch { return }
  for (const n of names) if (n !== 'baseline') rmSync(join(dir, n), { recursive: true, force: true })
}
