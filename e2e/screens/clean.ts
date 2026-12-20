import { rmSync } from 'node:fs'
import { join } from 'node:path'

/** לפני כל ריצה של npm run e2e:shots: מוחקים צילומים ישנים, כדי שהדף לא יערבב ריצות. */
export default function clean() {
  rmSync(join(import.meta.dirname, '..', 'shots'), { recursive: true, force: true })
}
