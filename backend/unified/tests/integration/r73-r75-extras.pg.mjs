// Run against a DISPOSABLE Postgres only (see README.md here). The real campaign-api routes (campaign-extras.mjs) against the real
// R73/R74/R75 SQL: tehillim (claim, read, book + approval, whole book counted once), wheel (one spin a day, paid once), tickets.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { pool, ctx, seed } from './r72-pg-harness.mjs'
import { participantExtrasRoute, publicExtrasRoute, adminExtrasRoute } from '../../supabase/functions/_shared/campaign-extras.mjs'

after(() => pool.end())
const P = (s, pl, action, extra = {}) => participantExtrasRoute({ action, campaign_id: s.camp, run_id: s.crun, profile_id: pl.pid, device_token: pl.tok, ...extra }, ctx())
const A = (s, user, action, extra = {}) => adminExtrasRoute({ action, campaign_id: s.camp, ...extra }, user, ctx())

test('tehillim: off until the owner turns it on; a stranger cannot', async () => {
  const s = await seed(3)
  assert.deepEqual((await P(s, s.players[0], 'participant-tehillim-claim')).body, { state: 'off' })
  assert.equal((await A(s, s.other, 'admin-tehillim-save', { tehillim: { enabled: true, mode: 'both' } })).status, 403)
  const on = await A(s, s.owner, 'admin-tehillim-save', { tehillim: { enabled: true, mode: 'both' } })
  assert.equal(on.status, 200)
  assert.equal(on.body.free, 150)
  const pub = await publicExtrasRoute({ action: 'public-tehillim', campaign_id: s.camp }, ctx())
  assert.deepEqual(pub.body, { enabled: true, mode: 'both', round: 1, books_done: 0, read: 0, reading: 0, free: 150 })
})

test('tehillim: 30 people claim at once and get 30 different chapters; reading counts once', async () => {
  const s = await seed(30)
  await A(s, s.owner, 'admin-tehillim-save', { tehillim: { enabled: true, mode: 'both' } })
  const got = await Promise.all(s.players.map((pl) => P(s, pl, 'participant-tehillim-claim')))
  const ch = got.map((r) => r.body.chapter)
  assert.ok(got.every((r) => r.status === 200 && r.body.state === 'claimed'))
  assert.equal(new Set(ch).size, 30)
  const again = await P(s, s.players[0], 'participant-tehillim-claim')
  assert.equal(again.body.chapter, ch[0], 'the same chapter again, not a new one')
  const done = await P(s, s.players[0], 'participant-tehillim-done', { chapter: ch[0] })
  assert.equal(done.body.counted, true)
  assert.equal((await P(s, s.players[0], 'participant-tehillim-done', { chapter: ch[0] })).body.counted, false, 'second tap counts nothing')
  assert.equal((await P(s, s.players[1], 'participant-tehillim-done', { chapter: ch[0] })).body.counted, false, 'not my chapter')
  const st = await P(s, s.players[0], 'participant-tehillim-state')
  assert.equal(st.body.read, 1)
  assert.equal(st.body.mine, null)
})

test('tehillim book: all or nothing, waits for approval, viewer cannot approve', async () => {
  const s = await seed(3)
  await A(s, s.owner, 'admin-tehillim-save', { tehillim: { enabled: true, mode: 'both' } })
  const mine = (await P(s, s.players[1], 'participant-tehillim-claim')).body.chapter
  const taken = await P(s, s.players[0], 'participant-tehillim-book', { chapters: [mine, mine === 1 ? 2 : 1] })
  assert.equal(taken.status, 409); assert.equal(taken.body.code, 'TAKEN')
  const ok = await P(s, s.players[0], 'participant-tehillim-book', { chapters: [mine === 1 ? 2 : 1, mine === 3 ? 4 : 3] })
  assert.equal(ok.status, 200); assert.equal(ok.body.pending, 2); assert.equal(ok.body.reading, 3)
  const viewer = randomUUID()
  await pool.query(`insert into auth.users(id,email,email_confirmed_at) values($1,'v@x.test',now())`, [viewer])
  await pool.query(`insert into public.gm_campaign_staff(campaign_id,user_id,role,permissions,active) values($1,$2,'viewer','{read}',true)`, [s.camp, viewer])
  assert.equal((await A(s, viewer, 'admin-tehillim-get')).status, 200, 'a viewer may look')
  assert.equal((await A(s, viewer, 'admin-tehillim-decide', { request_id: ok.body.request_id, approve: true })).status, 403)
  const yes = await A(s, s.owner, 'admin-tehillim-decide', { request_id: ok.body.request_id, approve: true })
  assert.equal(yes.body.read, 2); assert.deepEqual(yes.body.pending, [])
})

test('wheel: one spin a day, the second returns the same result and pays nothing', async () => {
  const s = await seed(2)
  assert.equal((await P(s, s.players[0], 'participant-wheel-spin')).body.code, 'OFF')
  const w = await A(s, s.owner, 'admin-wheel-save', { wheel: { enabled: true, slices: [{ label: '10 נקודות', points: 10 }, { label: '20 נקודות', points: 20 }] } })
  assert.equal(w.status, 200); assert.equal(w.body.slices.length, 2)
  const first = await P(s, s.players[0], 'participant-wheel-spin')
  assert.equal(first.body.again, false)
  const second = await P(s, s.players[0], 'participant-wheel-spin')
  assert.deepEqual({ ...second.body, again: false }, first.body); assert.equal(second.body.again, true)
  const pts = await pool.query(`select coalesce(sum(delta),0)::int s, count(*)::int n from public.gm_score_adjustments where profile_id=$1`, [s.players[0].pid])
  assert.deepEqual(pts.rows[0], { s: first.body.points, n: 1 })
  const st = await P(s, s.players[0], 'participant-wheel-state')
  assert.equal(st.body.mine.label, first.body.label)
  assert.equal((await A(s, s.owner, 'admin-wheel-get')).body.spun_today, 1)
})

test('tickets: my count and the owner table (read only)', async () => {
  const s = await seed(2)
  const mine = await P(s, s.players[0], 'participant-tickets')
  assert.equal(mine.status, 200); assert.equal(mine.body.today, 0); assert.equal(mine.body.chance_today_pct, 0)
  const t = await A(s, s.owner, 'admin-tickets', { run_id: s.crun })
  assert.equal(t.status, 200); assert.deepEqual(t.body.rows, [])
  assert.equal((await A(s, s.other, 'admin-tickets', { run_id: s.crun })).status, 403)
})
