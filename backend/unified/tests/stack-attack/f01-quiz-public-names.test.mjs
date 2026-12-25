// F-01 (medium, privacy): a campaign set to "בלי שמות" (name_privacy hidden, the default for live campaigns) still shows
// every child's full display name to ANY anonymous visitor through the live quiz projector endpoint.
// Chain (no account, no participation): public snapshot v2 -> campaign.id -> public-live-teasers -> live code -> public-live-screen
// -> view.lobby[].name, view.answered.recent[].name (open question) and view.board[].name (board, podium, and for 2 hours after
// the end) = the participants' full aliases. The same happens with name_privacy 'initials' (verified by hand, not in this test).
// The dashboard promises: "השם המלא לא נשלח לדף בכלל, ולכן אי אפשר לגלות אותו" (People.tsx, Access()).
// Fixed: without the key from the host's room the screen gets characters without names and no push channel (screenKey, withoutNames).
import test from 'node:test'
import assert from 'node:assert/strict'
import * as L from './lib.mjs'
import { startQuiz, join } from './quiz.mjs'

test('F-01 live quiz public screen hides names when the campaign hides names', { skip: await L.skipUnlessStack() }, async (t) => {
  const owner = await L.signup('f01')
  const A = await L.launched(owner)
  assert.equal(A.rec.name_privacy, 'hidden', 'the campaign hides names (server default)')
  const kids = [await L.enroll(A.id, 'נועה כהן ' + L.uniq(), A.rec.groups[0].id), await L.enroll(A.id, 'יוסי לוי ' + L.uniq(), A.rec.groups[1].id)]
  const q = await startQuiz(owner, A.id)
  for (const k of kids) assert.equal((await join(k, q.runId)).status, 200)
  // 1) the public campaign file gives the campaign id (and, correctly, no names)
  let snap
  for (let i = 0; i < 20; i++) { snap = await L.req(`${L.GW}/storage/v1/object/public/givemitz-public-snapshots/snapshots-v2/${A.rec.slug}.json`, { method: 'GET' }); if (snap.status === 200) break; await new Promise((r) => setTimeout(r, 500)) }
  assert.equal(snap.status, 200)
  assert.equal(snap.body.campaign.name_privacy, 'hidden')
  for (const k of kids) assert.ok(!snap.raw.toString().includes(k.alias), 'the campaign file itself keeps names out')
  // 2) the teasers (shown on the public page) give the live code, 3) the projector view takes only the code
  const teasers = await L.api({ action: 'public-live-teasers', campaign_id: snap.body.campaign.id })
  const code = teasers.body.find((x) => x.live)?.live.code
  assert.match(code, /^[1-8]\d{5}$/)
  const screen = await L.api({ action: 'public-live-screen', code })
  assert.equal(screen.status, 200)
  t.diagnostic(`anonymous projector view lobby: ${JSON.stringify(screen.body.view.lobby)}`)
  // every public stage, so a fix of the lobby alone does not pass: lobby, who answered (open question), the board after it
  const views = { lobby: screen.body }
  assert.equal((await q.host('start')).status, 200)
  for (let i = 0; i < 20 && views.answered === undefined; i++) {
    const v = await L.api({ action: 'public-live-screen', code })
    if (v.body.view?.state === 'QUESTION_OPEN') {
      assert.equal((await L.api({ action: 'participant-live-answer', campaign_id: A.id, run_id: kids[0].run_id, profile_id: kids[0].profile_id, device_token: kids[0].device_token, live_run_id: q.runId, q: 0, choice: ['o2'] })).status, 200)
      views.answered = (await L.api({ action: 'public-live-screen', code })).body
    } else if ((await q.host('next')).status !== 200) await new Promise((r) => setTimeout(r, 500))
  }
  assert.equal((await q.host('close')).status, 200)
  for (let i = 0; i < 3 && views.board === undefined; i++) {
    assert.equal((await q.host('next')).status, 200)
    const v = (await L.api({ action: 'public-live-screen', code })).body
    if (v.view?.board?.length) views.board = v
  }
  assert.ok(views.answered && views.board, 'reached the open question and the board')
  assert.equal(screen.body.channel, null, 'no push channel: the pushes carry names')
  const host = await L.api({ action: 'admin-live-host', campaign_id: A.id, run_id: q.runId }, { token: owner.token })
  assert.match(host.body.screenKey, /^[\w-]{24}$/)
  const room = await L.api({ action: 'public-live-screen', code, key: host.body.screenKey })
  assert.ok(room.body.view.board.every((x) => x.name), 'the host\'s own screen shows the names')
  assert.equal((await L.api({ action: 'public-live-screen', code, key: 'x'.repeat(24) })).body.view.namesHidden, true, 'a wrong key is no key')
  const leaked = Object.entries(views).flatMap(([stage, body]) => kids.filter((k) => JSON.stringify(body).includes(k.alias)).map((k) => `${stage}: ${k.alias}`))
  assert.deepEqual(leaked, [], 'an anonymous visitor must not get full names of a campaign that hides names')
})
