// Live quiz helpers (R72) for the stack attack tests.
import { randomUUID } from 'node:crypto'
import * as L from './lib.mjs'

export const quizBody = (over = {}) => ({
  title: 'חידון ' + L.uniq(), description: '', cover_emoji: '🎯', scheduled_at: null,
  settings: { scoring: 'speed', competition: 'solo', teamScore: 'average', flow: 'reveal_then_board', boardEvery: 1, autoAdvanceSec: 0, shuffleOptions: false, streakBonus: true, lateJoin: true, theme: 'classic',
    campaign: { affects: false, participation: 0, perCorrect: 0, ratePer100: 0, winners: [0], cap: 1, mode: 'all' } },
  questions: [{ id: 'q1', kind: 'single', text: 'כמה זה אחד ועוד אחד?', options: [{ id: 'o1', text: 'אחת' }, { id: 'o2', text: 'שתיים' }], correct: ['o2'], timeSec: 60, points: 'standard' }],
  ...over,
})

/** Owner saves and starts a (non-practice) live quiz. Returns {runId, code, host(t)} where host(t) performs a host action. */
export async function startQuiz(owner, campaignId, over = {}, hostUser = owner) {
  const z = await L.api({ action: 'admin-live-save', campaign_id: campaignId, quiz: quizBody(over) }, { token: owner.token })
  if (z.status !== 200) throw new Error('quiz save ' + z.status + JSON.stringify(z.body))
  const s = await L.api({ action: 'admin-live-start', campaign_id: campaignId, quiz_id: z.body.id, practice: false }, { token: hostUser.token })
  if (s.status !== 200) throw new Error('quiz start ' + s.status + JSON.stringify(s.body))
  const runId = s.body.runId
  let version = (await L.api({ action: 'admin-live-host', campaign_id: campaignId, run_id: runId }, { token: hostUser.token })).body.view.version
  const host = async (t, extra = {}) => {
    const r = await L.api({ action: 'admin-live-act', campaign_id: campaignId, run_id: runId, request_id: randomUUID(), expected: version, a: { t, ...extra } }, { token: hostUser.token })
    if (r.status === 200) version = r.body.version
    return r
  }
  return { runId, code: s.body.code, quizId: z.body.id, host }
}
export const live = (p, runId) => ({ campaign_id: p.campaign_id, run_id: p.run_id, profile_id: p.profile_id, device_token: p.device_token, live_run_id: runId })
export const join = (p, runId, avatar = 'cat.1.1') => L.api({ action: 'participant-live-join', ...live(p, runId), avatar })
