// Role × action permission matrix on the real local stack (task 5 part 7). Every cell is a real HTTP call with fresh state.
// Prints the whole table; fails on any cell that differs from EXPECTED (matrix.mjs). Skips without the stack.
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import * as L from './lib.mjs'
import { cast } from './fixture.mjs'
import { ROLES, ACTIONS, EXPECTED, cell } from './matrix.mjs'

test('role × action matrix (staff and outsiders)', { skip: await L.skipUnlessStack(), timeout: 180_000 }, async (t) => {
  const c = await cast()
  const rows = [], wrong = []
  for (const a of ACTIONS) {
    const row = []
    for (const [i, role] of ROLES.entries()) {
      const want = EXPECTED[a[0]][i]
      if (want === null) { row.push('-'); continue }
      const got = (await cell(c, a, role)).out
      row.push(got)
      if (got !== want) wrong.push(`${a[0]} / ${role}: got ${got}, expected ${want}`)
    }
    rows.push([a[0], ...row])
  }
  const owner = await cell(c, ACTIONS.find((a) => a[0] === 'team-revoke (viewer)'), 'owner')
  t.diagnostic(['action', ...ROLES].join(' | '))
  for (const r of rows) t.diagnostic(r.join(' | '))
  assert.deepEqual(wrong, [])
  assert.equal(owner.status, 200, 'the owner removes a staff member')
})

test('participant credential × participant action', { skip: await L.skipUnlessStack(), timeout: 120_000 }, async (t) => {
  const c = await cast()
  const asOther = (p, q) => ({ ...L.cred(p), profile_id: q.profile_id })            // my token, someone else's profile
  const foreign = (p, target) => ({ ...L.cred(p), campaign_id: target.campaign_id, run_id: target.run_id }) // other campaign's token on these ids
  const actions = [
    ['submit-report', (k) => ({ action: 'submit-report', ...k, mission_id: c.mA.id, client_request_id: randomUUID(), quantity: 1, answers: { quantity: 1 } })],
    ['participant-progress', (k) => ({ action: 'participant-progress', ...k })],
    ['participant-report-history', (k) => ({ action: 'participant-report-history', ...k })],
    ['participant-achievements', (k) => ({ action: 'participant-achievements', ...k })],
    ['participant-private-rank', (k) => ({ action: 'participant-private-rank', ...k })],
    ['participant-missions', (k) => ({ action: 'participant-missions', ...k })],
    ['participant-boxes', (k) => ({ action: 'participant-boxes', ...k })],
    ['participant-shop-view', (k) => ({ action: 'participant-shop-view', ...k })],
    ['participant-set-goal', (k) => ({ action: 'participant-set-goal', ...k, goal: 5 })],
    ['participant-tickets', (k) => ({ action: 'participant-tickets', ...k })],
  ]
  const creds = [['own', L.cred(c.p1)], ['other profile, own token', asOther(c.p1, c.p2)], ['campaign B token', foreign(c.pB, c.p1)], ['no token', { ...L.cred(c.p1), device_token: undefined }]]
  const bad = []
  t.diagnostic(['action', ...creds.map((x) => x[0])].join(' | '))
  for (const [name, build] of actions) {
    const row = [name]
    for (const [cn, k] of creds) {
      const r = await L.api(build(k))
      row.push(String(r.status))
      if (cn === 'own' ? r.status >= 500 : r.status < 400) bad.push(`${name} with ${cn}: ${r.status}`)
    }
    t.diagnostic(row.join(' | '))
  }
  assert.deepEqual(bad, [], 'a participant credential opens only its own profile')
})
