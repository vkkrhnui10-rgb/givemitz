// F-01 (medium, privacy): a campaign set to "בלי שמות" (name_privacy hidden, the default for live campaigns) still shows
// every child's full display name to ANY anonymous visitor through the live quiz projector endpoint.
// Chain (no account, no participation): public snapshot v2 -> campaign.id -> public-live-teasers -> live code -> public-live-screen
// -> view.lobby[].name (and board/all/answered.recent later) = the participants' full aliases.
// The dashboard promises: "השם המלא לא נשלח לדף בכלל, ולכן אי אפשר לגלות אותו" (People.tsx, Access()).
// Expected failure today (todo). It flips to passing when the public quiz view applies the campaign's name privacy.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as L from './lib.mjs'
import { startQuiz, join } from './quiz.mjs'

test('F-01 live quiz public screen hides names when the campaign hides names', { todo: 'F-01: public-live-screen/teasers leak full aliases of a name_privacy=hidden campaign', skip: await L.skipUnlessStack() }, async (t) => {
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
  const leaked = kids.filter((k) => JSON.stringify(screen.body).includes(k.alias)).map((k) => k.alias)
  t.diagnostic(`anonymous projector view lobby: ${JSON.stringify(screen.body.view.lobby)}`)
  assert.deepEqual(leaked, [], 'an anonymous visitor must not get full names of a campaign that hides names')
})
