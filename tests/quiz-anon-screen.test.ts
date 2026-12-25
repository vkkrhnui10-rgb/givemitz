/** F-01: a screen opened with the six digits only calls players by their character; the same character keeps its name between reads. */
import { expect, test } from 'vitest'
import { byCharacter } from '../src/features/quiz/anon'
import type { PublicView } from '../src/features/quiz/engine'

const p = (avatar: string) => ({ name: '', avatar })
const v = (x: object) => ({ lobby: [], board: null, ...x }) as unknown as PublicView
test('characters instead of names, and two alike are told apart', () => {
  const x = byCharacter(v({ namesHidden: true, lobby: [p('fox.0.0'), p('cat.2.1'), p('fox.0.0')], board: [p('cat.2.1')], answered: { n: 1, recent: [p('cat.2.1')] } }))
  expect(x.lobby.map((y) => y.name)).toEqual(['שועל כתום', 'חתול ירוק', 'שועל כתום (2)'])
  expect([x.board![0].name, x.answered!.recent[0].name]).toEqual(['חתול ירוק', 'חתול ירוק'])
})
test('the host\'s own screen is left as it is', () => { const x = v({ lobby: [{ name: 'דנה', avatar: 'fox.0.0' }] }); expect(byCharacter(x)).toBe(x) })
