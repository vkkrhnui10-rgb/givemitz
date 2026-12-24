import { expect, it } from 'vitest'
import { createLiveQuiz } from '../src/api/live/quiz'
import { U, channel, view } from './helpers/quizView'

const api = (answers: Record<string, unknown>) => {
  const calls: string[] = []
  return { calls, qa: createLiveQuiz({ owner: async () => ({}), findProfile: () => null, hostName: () => '', transport: async (b) => { calls.push(b.action); return { status: answers[b.action] ? 200 : 404, data: answers[b.action] ?? {} } } }) }
}
it('the big screen gets the push connection that the server sends, and works without one', async () => {
  const a = channel()
  expect((await api({ 'public-live-screen': { view: view('LOBBY', 1), channel: a } }).qa.screen('123456')).channel).toEqual(a)
  expect((await api({ 'public-live-screen': { view: view('LOBBY', 1) } }).qa.screen('123456')).channel).toBeNull()
})
it('joining asks for a code once; a wrong code is asked again', async () => {
  const good = api({ 'public-live-lookup': { runId: U(5), campaignId: U(1), slug: 'camp-aa', title: 'x', state: 'LOBBY', demo: false } })
  expect((await good.qa.lookup('123456'))?.runId).toBe(U(5)); await good.qa.lookup('123456'); expect(good.calls).toHaveLength(1)
  const wrong = api({}); expect(await wrong.qa.lookup('123456')).toBeNull(); await wrong.qa.lookup('123456'); expect(wrong.calls).toHaveLength(2)
})
