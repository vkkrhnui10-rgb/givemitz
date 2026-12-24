// F-02 (low, design decision): after a participant moves to a new device with their recovery code, the OLD code keeps working
// for one hour (gm_recover_profile replay window). Whoever still holds the old code (a screenshot in a family chat, the old
// phone) gets the CURRENT device session AND the NEXT recovery code, which lets them take the profile over for good later.
// Expected failure today (todo). It flips when a used recovery code stops working (or the replay window is a few minutes and
// does not return the next recovery code to a second caller).
import test from 'node:test'
import assert from 'node:assert/strict'
import * as L from './lib.mjs'

test('F-02 a used recovery code no longer opens the profile', { todo: 'F-02: old recovery code replays for 1 hour and returns the new session + next recovery code', skip: await L.skipUnlessStack() }, async (t) => {
  const owner = await L.signup('f02')
  const A = await L.launched(owner)
  const p = await L.enroll(A.id, 'ילד ' + L.uniq(), A.rec.groups[0].id)
  const moved = await L.api({ action: 'recover-profile', campaign_id: A.id, recovery_key: p.recovery_key })
  assert.equal(moved.status, 200, 'the child moves to a new device')
  const oldToken = await L.api({ action: 'participant-progress', run_id: p.run_id, profile_id: p.profile_id, device_token: p.device_token })
  assert.equal(oldToken.status, 403, 'the old device session is revoked (this part works)')
  // someone else still has the OLD code
  const thief = await L.api({ action: 'recover-profile', campaign_id: A.id, recovery_key: p.recovery_key })
  t.diagnostic(`old code again -> ${thief.status}; same session as the new device: ${thief.body.device_token === moved.body.device_token}; next recovery code handed out: ${thief.body.recovery_key === moved.body.recovery_key}`)
  // Either fix flips this: the used code is refused, or a short replay no longer hands the NEXT recovery code to a second caller.
  assert.ok(!(thief.status === 200 && thief.body.recovery_key === moved.body.recovery_key), 'a recovery code that was already used must not hand out the profile again')
})
