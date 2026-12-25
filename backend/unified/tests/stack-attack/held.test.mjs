// Attacks that HELD on the real local stack (task 5 part 7). Each test proves one rule with real calls and DB counts;
// a failure here means a protection regressed. Skips without the stack.
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import * as L from './lib.mjs'
import { cast, invite, accept, report, missions } from './fixture.mjs'
import { startQuiz, join, live } from './quiz.mjs'

const skip = await L.skipUnlessStack()
const opts = { skip, timeout: 120_000 }
let shared
const C = () => (shared ??= cast())
const count = (r, key = (x) => x.status + (x.body?.code ? ':' + x.body.code : '')) => r.reduce((a, x) => ((a[key(x)] = (a[key(x)] ?? 0) + 1), a), {})
const sub = (p, m, extra = {}) => L.api({ action: 'submit-report', ...L.cred(p), mission_id: m, client_request_id: randomUUID(), quantity: 1, answers: { quantity: 1 }, ...extra })
const points = (p) => L.psql(`select coalesce(sum(amount),0) from gm_effective_score_ledger where run_id='${p.run_id}' and profile_id='${p.profile_id}'`).then(Number)

test('reports: no reporting in another name or into another campaign', opts, async () => {
  const c = await C()
  assert.equal((await sub(c.p1, c.mA.id, { profile_id: c.p2.profile_id })).status, 403, 'my token + another profile')
  assert.equal((await sub(c.pB, c.mA.id, { campaign_id: c.A.id, run_id: c.p1.run_id })).status, 403, "campaign B's token on campaign A")
  assert.equal((await sub(c.p1, c.mB.id)).status, 409, "campaign B's task")
  assert.equal((await sub(c.p1, c.mA.id, { run_id: c.pB.run_id })).status, 400, "campaign B's run")
})

test('reports: client-sent amounts are not trusted', opts, async () => {
  const c = await C()
  for (const extra of [{ quantity: 2, answers: { quantity: 2 } }, { answers: { quantity: 100 } }, { quantity: 1.5, answers: { quantity: 1.5 } }, { answers: { quantity: 1, points: 1000 } }])
    assert.equal((await sub(c.p1, c.mA.id, extra)).status, 400, JSON.stringify(extra))
})

test('reports: 30 parallel replays of one report make one report', opts, async () => {
  const c = await C(), id = randomUUID()
  const rs = await Promise.all(Array.from({ length: 30 }, () => sub(c.p1, c.mA.id, { client_request_id: id })))
  assert.deepEqual(count(rs), { 200: 30 })
  assert.equal(new Set(rs.map((r) => r.body.submission_id)).size, 1)
  assert.equal(await L.psql(`select count(*) from submissions where client_request_id='${id}'`), '1')
})

test('reports: once / daily-limit tasks hold under 25 parallel reports', opts, async () => {
  const owner = await L.signup('race')
  const t = (title, extra) => ({ kind: 'good-deed', title, description: '', points: 10, repeat: 'unlimited', approval: 'MANUAL', special: false, ...extra })
  const A = await L.launched(owner, { tasks: [t('יומי', { repeat: 'daily', daily_limit: 1 }), t('פעם אחת', { repeat: 'once' })] })
  const p = await L.enroll(A.id, 'רץ ' + L.uniq(), A.rec.groups[0].id)
  for (const m of await missions(owner, A.id)) {
    const rs = await Promise.all(Array.from({ length: 25 }, () => sub(p, m.id)))
    assert.deepEqual(count(rs), { 200: 1, '409:DAILY_LIMIT_REACHED': 24 }, m.title)
    assert.equal(await L.psql(`select count(*) from submissions where mission_id='${m.id}'`), '1')
  }
})

test('approvals: parallel approve by 3 reviewers pays once; approve/reject race ends consistent', opts, async () => {
  const c = await C()
  const s = await report(c.p1, c.mA.id)
  const rs = await Promise.all(Array.from({ length: 30 }, (_, i) => L.api({ action: 'approve-submission', campaign_id: c.A.id, submission_id: s }, { token: [c.owner, c.manager, c.guide][i % 3].token })))
  assert.equal(rs.filter((r) => r.body.result === 'APPROVED').length, 1)
  assert.equal(await L.psql(`select count(*) from score_ledger where submission_id='${s}'`), '1')
  const s2 = await report(c.p1, c.mA.id)
  await Promise.all(Array.from({ length: 20 }, (_, i) => i % 2 ? L.api({ action: 'approve-submission', campaign_id: c.A.id, submission_id: s2 }, { token: c.owner.token }) : L.api({ action: 'reject-submission', campaign_id: c.A.id, submission_id: s2, reason: 'לא נכון' }, { token: c.manager.token })))
  const [status, ledger] = (await L.psql(`select status||','||(select count(*) from score_ledger where submission_id=s.id) from submissions s where id='${s2}'`)).split(',')
  assert.equal(ledger, status === 'APPROVED' ? '1' : '0', `final ${status} with ${ledger} ledger rows`)
})

test('score corrections: one request id = one correction; parallel debits never go below zero', opts, async () => {
  const c = await C(), rq = randomUUID()
  const rs = await Promise.all(Array.from({ length: 20 }, () => L.api({ action: 'admin-adjust-score', campaign_id: c.A.id, run_id: c.p2.run_id, profile_id: c.p2.profile_id, request_id: rq, delta: 7, reason: 'תיקון מקביל' }, { token: c.owner.token })))
  assert.deepEqual(count(rs), { 200: 20 })
  assert.equal(await L.psql(`select count(*) from gm_score_adjustments where request_id='${rq}'`), '1')
  const bal = await points(c.p2)
  const neg = await Promise.all(Array.from({ length: 10 }, () => L.api({ action: 'admin-adjust-score', campaign_id: c.A.id, run_id: c.p2.run_id, profile_id: c.p2.profile_id, request_id: randomUUID(), delta: -bal, reason: 'הורדה מקבילה' }, { token: c.owner.token })))
  assert.equal(neg.filter((r) => r.status === 200).length, 1)
  assert.equal(await points(c.p2), 0)
})

test('reward shop: 20 parallel buys with 10 points buy one; the last item in stock sells once', opts, async () => {
  const c = await cast()
  const cat = await L.ws({ action: 'shop-catalog', campaign_id: c.A.id }, { token: c.owner.token })
  assert.equal((await L.ws({ action: 'shop-toggle', campaign_id: c.A.id, confirmed: true, enabled: true, version: cat.body.version }, { token: c.owner.token })).status, 200)
  const item = randomUUID(), last = randomUUID()
  for (const [id, stock] of [[item, 100], [last, 1]]) assert.equal((await L.ws({ action: 'shop-save-item', campaign_id: c.A.id, confirmed: true, id, name: 'פרס', description: '', points: 10, stock, active: true, version: 0 }, { token: c.owner.token })).status, 200)
  for (const p of [c.p1, c.p2]) await L.api({ action: 'approve-submission', campaign_id: c.A.id, submission_id: await report(p, c.mA.id) }, { token: c.owner.token })
  const buy = (p, id) => L.api({ action: 'participant-shop-buy', ...L.cred(p), item_id: id, request_id: randomUUID(), confirmed: true, version: 1 })
  const rs = await Promise.all(Array.from({ length: 20 }, () => buy(c.p1, item)))
  assert.equal(rs.filter((r) => r.status === 200).length, 1)
  assert.equal(await L.psql(`select count(*) from gm_r30_orders where profile_id='${c.p1.profile_id}'`), '1')
  const two = await Promise.all([buy(c.p2, last), buy(c.p2, last)])
  assert.equal(two.filter((r) => r.status === 200).length, 1)
})

test('surprise boxes: a box opens once (15 parallel), only by its owner; guides grant only to their group', opts, async () => {
  const c = await C()
  const bx = await L.api({ action: 'admin-box-save', campaign_id: c.A.id, box_id: null, box: { design: 'gift', title: 'תיבה', teaser: '', rewards: [{ kind: 'points', amount: 50 }], trigger: { kind: 'manual' } } }, { token: c.owner.token })
  const grant = (who, p) => L.api({ action: 'admin-box-grant', campaign_id: c.A.id, box_id: bx.body.box.id, profile_id: p.profile_id, request_id: randomUUID() }, { token: c[who].token })
  assert.equal((await grant('guide', c.p2)).status, 403, 'guide → other group')
  assert.equal((await grant('owner', c.pB)).status, 403, 'campaign B profile')
  const g = await grant('owner', c.p1)
  assert.equal(g.status, 200)
  const before = await points(c.p1)
  const op = await Promise.all(Array.from({ length: 15 }, () => L.api({ action: 'participant-box-open', ...L.cred(c.p1), grant_id: g.body.grant_id, request_id: randomUUID() })))
  assert.deepEqual(count(op), { 200: 15 })
  assert.equal(await points(c.p1), before, 'opening shows the content; the points were counted once, at the grant')
  assert.equal((await L.api({ action: 'participant-box-open', ...L.cred(c.p2), grant_id: g.body.grant_id, request_id: randomUUID() })).status, 403)
})

test('enrollment: capacity holds under 16 parallel joins; cross-campaign ids refused', opts, async () => {
  const A = await L.launched(await L.signup('cap')), B = await L.launched(await L.signup('cap2'))
  const en = (camp, extra = {}, ip) => L.api({ action: 'enroll-participant', campaign_id: camp.id, alias: 'בודק ' + L.uniq(), group_id: camp.rec.groups[0].id, challenge: 'local-test-token-' + Date.now(), enrollment_key: L.hex64(), ...extra }, ip ? { headers: { 'x-test-ip': ip } } : {})
  const rs = await Promise.all(Array.from({ length: 16 }, (_, i) => en(A, {}, `198.51.100.${i + 1}`)))
  assert.equal(rs.filter((r) => r.status === 201).length, 10, 'free plan: 10 participants')
  assert.equal(await L.psql(`select count(*) from participant_profiles where campaign_id='${A.id}'`), '10')
  assert.equal((await en(B, { group_id: A.rec.groups[0].id })).status, 400, "campaign A's group in B")
  assert.equal((await en(B, { run_id: A.rec.run_id })).status, 409, "campaign A's run in B")
  const key = L.hex64()
  assert.equal((await en(B, { enrollment_key: key, alias: 'קבוע' })).status, 201)
  assert.equal((await en(A, { enrollment_key: key, alias: 'קבוע' })).status, 409, 'the same join key in another campaign')
  for (const alias of ['abc\u202Edef', '\u200B\u200B', 'a\u0001b']) assert.equal((await en(B, { alias })).status, 400, JSON.stringify(alias))
})

test('task quiz (R54): one attempt under 10 parallel answers; the key is in no public file', opts, async () => {
  const owner = await L.signup('r54')
  const A = await L.launched(owner, { tasks: [{ kind: 'quiz', title: 'חידון', description: '', points: 10, repeat: 'unlimited', approval: 'MANUAL', special: false }] })
  const [q] = await missions(owner, A.id)
  assert.equal((await L.api({ action: 'admin-quiz', campaign_id: A.id, mission_id: q.id, op: 'save', expected_version: q.version, options: ['אלף', 'בית', 'גימל'], correct: 'בית' }, { token: owner.token })).status, 200)
  const p = await L.enroll(A.id, 'שואל ' + L.uniq(), A.rec.groups[0].id)
  const rs = await Promise.all(['אלף', 'בית', 'גימל', 'אלף', 'בית', 'גימל', 'אלף', 'בית', 'גימל', 'בית'].map((answer) => L.api({ action: 'participant-quiz-answer', ...L.cred(p), mission_id: q.id, client_request_id: randomUUID(), answer })))
  assert.equal(rs.filter((r) => r.status === 200).length, 1)
  assert.equal(await L.psql(`select count(*) from submissions where mission_id='${q.id}'`), '1')
  // Wait until the public file really carries this quiz task (the publisher is asynchronous), so the check below is never empty. A file published between the launch and the saved answers lists the task without options: not that one.
  const file = (path) => L.req(`${L.GW}/storage/v1/object/public/givemitz-public-snapshots/${path}`, { method: 'GET' })
  let v2
  for (let i = 0; i < 40; i++) {
    v2 = await file(`snapshots-v2/${A.rec.slug}.json`)
    if (v2.status === 200 && v2.body.missions?.some((x) => x.id === q.id && x.field_schema?.[0]?.options?.length)) break
    await new Promise((r) => setTimeout(r, 500))
  }
  const m = v2.body.missions?.find((x) => x.id === q.id)
  assert.ok(m, 'the public v2 file lists the quiz task')
  assert.equal(m.quiz, true)
  assert.deepEqual(m.field_schema?.[0]?.options, ['אלף', 'בית', 'גימל'], 'the options are public, in the order the manager wrote them')
  for (const f of [v2, await file(`snapshots/${A.rec.slug}.json`)])
    if (f.status === 200) assert.ok(!/"(correct|answer_key|solution)"\s*:\s*["[]/.test(f.raw.toString()), 'no answer key in a public file')
})

test('live quiz: no answer before the reveal, one answer per question, no outsiders, no guide hosts', opts, async () => {
  const c = await C()
  const q = await startQuiz(c.owner, c.A.id, {}, c.manager)
  assert.equal((await join(c.p1, q.runId)).status, 200)
  assert.equal((await join(c.pB, q.runId)).status, 404, 'participant of B with own ids')
  assert.equal((await L.api({ action: 'participant-live-join', ...live(c.pB, q.runId), campaign_id: c.A.id, run_id: c.p1.run_id, avatar: 'cat.1.1' })).status, 403, 'participant of B with A ids')
  assert.equal((await L.api({ action: 'admin-live-host', campaign_id: c.A.id, run_id: q.runId }, { token: c.guide.token })).status, 403)
  for (const t of ['start', 'next', 'next', 'next', 'next']) assert.equal((await q.host(t)).status, 200, t)
  const st = await L.api({ action: 'participant-live-state', ...live(c.p1, q.runId) })
  const scr = await L.api({ action: 'public-live-screen', code: q.code })
  assert.equal(st.body.view.state, 'QUESTION_OPEN')
  for (const v of [st.body, scr.body]) { assert.equal(v.view.reveal, null); assert.ok(!JSON.stringify(v).includes('"correct":['), 'no answer key') }
  assert.equal((await L.api({ action: 'participant-live-answer', ...live(c.p1, q.runId), q: 1, choice: ['o1'] })).body.code, 'CLOSED')
  assert.equal((await L.api({ action: 'participant-live-answer', ...live(c.p1, q.runId), q: 0, choice: ['o2'] })).status, 200)
  assert.equal((await L.api({ action: 'participant-live-answer', ...live(c.p1, q.runId), q: 0, choice: ['o1'] })).status, 200)
  const me = (await L.api({ action: 'participant-live-state', ...live(c.p1, q.runId) })).body.me
  assert.deepEqual(me.answeredCurrent, ['o2'], 'the first answer stands')
  assert.equal(me.score, 0, 'the score of the open question is hidden')
  assert.equal(me.last, null)
})

test('invitations: wrong account, reuse, expired, cancelled and revoked members are refused', opts, async () => {
  const c = await C()
  const acc = (who, tok) => L.ws({ action: 'team-accept', invite_token: tok }, { token: who.token })
  const [x, y, z] = await Promise.all(['ix', 'iy', 'iz'].map(L.signup))
  const i1 = await invite(c.owner, c.A.id, x, 'guide', c.g1.id)
  assert.equal((await acc(y, i1.invite_token)).status, 403, 'another account')
  assert.equal((await acc(x, i1.invite_token)).status, 200)
  assert.equal((await acc(x, i1.invite_token)).status, 403, 'used again')
  const i2 = await invite(c.owner, c.A.id, y, 'viewer')
  await L.psql(`update gm_staff_invites set expires_at=now()-interval '1 minute' where id='${i2.id}'`) // our own test row
  assert.equal((await acc(y, i2.invite_token)).status, 403, 'expired')
  const i3 = await invite(c.owner, c.A.id, y, 'viewer')
  assert.equal((await L.ws({ action: 'team-cancel-invite', campaign_id: c.A.id, invite_id: i3.id }, { token: c.owner.token })).status, 200)
  assert.equal((await acc(y, i3.invite_token)).status, 403, 'cancelled')
  assert.equal((await acc(c.owner, (await invite(c.owner, c.A.id, c.owner, 'manager')).invite_token)).status, 403, 'owner accepting own invite')
  assert.equal((await L.ws({ action: 'team-invite', campaign_id: c.A.id, email: 'q@example.com', role: 'guide', group_id: c.B.rec.groups[0].id, permissions: ['read', 'review'] }, { token: c.owner.token })).status, 400, "campaign B's group")
  const [i5, i6] = [await invite(c.owner, c.A.id, z, 'manager'), await invite(c.owner, c.A.id, z, 'manager')]
  await accept(z, i5.invite_token)
  assert.equal((await L.ws({ action: 'team-revoke', campaign_id: c.A.id, user_id: z.id }, { token: c.owner.token })).status, 200)
  assert.equal((await acc(z, i6.invite_token)).status, 403, 'a second pending invite after removal')
  assert.equal((await L.api({ action: 'approve-submission', campaign_id: c.A.id, submission_id: await report(c.p2, c.mA.id) }, { token: z.token })).status, 403, 'removed member approves')
})

test('cross-campaign: staff of A cannot act on B, ids of B cannot be used through A', opts, async () => {
  const c = await C()
  const sB = await report(c.pB, c.mB.id)
  assert.equal((await L.api({ action: 'approve-submission', campaign_id: c.A.id, submission_id: sB }, { token: c.guide.token })).status, 403)
  assert.equal((await L.api({ action: 'approve-submission', campaign_id: c.B.id, submission_id: sB }, { token: c.manager.token })).status, 403)
  assert.equal((await L.ws({ action: 'team-queue', campaign_id: c.B.id }, { token: c.manager.token })).status, 403)
  assert.equal((await L.api({ action: 'admin-adjust-score', campaign_id: c.A.id, run_id: c.p1.run_id, profile_id: c.pB.profile_id, request_id: randomUUID(), delta: 5, reason: 'קפיצה בין' }, { token: c.owner.token })).status, 403)
  assert.equal((await L.api({ action: 'admin-assign-group', campaign_id: c.A.id, profile_id: c.pB.profile_id, group_id: c.g1.id }, { token: c.owner.token })).status, 403)
  assert.notEqual((await L.api({ action: 'admin-tickets-grant', campaign_id: c.A.id, run_id: c.pB.run_id, profile_id: c.pB.profile_id, request_id: randomUUID(), tickets: 1, reason: 'x' }, { token: c.manager.token })).status, 200)
})

test('tokens: quiz Realtime tokens, forged and tampered tokens and foreign origins are refused', opts, async () => {
  const c = await C()
  const q = await startQuiz(c.owner, c.A.id)
  const rt = (await join(c.p2, q.runId)).body.channel.token
  const claims = JSON.parse(Buffer.from(rt.split('.')[1], 'base64url'))
  assert.equal(claims.role, 'gm_quiz_rt'); assert.equal(claims.quiz_role, 'player'); assert.ok(claims.exp - claims.iat <= 900)
  assert.equal((await L.api({ action: 'list-my-campaigns' }, { token: rt })).status, 401)
  assert.equal((await L.ws({ action: 'my-campaigns' }, { token: rt })).status, 401)
  assert.equal((await L.fn('studio-editor', { action: 'read', campaign_id: c.A.id }, { token: rt })).status, 401)
  assert.equal((await L.req(`${L.GW}/rest/v1/campaigns?select=id&limit=1`, { method: 'GET', headers: { apikey: 'sb_publishable_local', authorization: 'Bearer ' + rt } })).status, 403)
  const none = Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url') + '.' + Buffer.from(JSON.stringify({ sub: c.owner.id, role: 'authenticated', aud: 'authenticated', exp: 4e9, aal: 'aal2' })).toString('base64url') + '.x'
  assert.equal((await L.api({ action: 'list-my-campaigns' }, { token: none })).status, 401)
  const [h, b, s] = c.owner.token.split('.'), up = { ...JSON.parse(Buffer.from(b, 'base64url')), aal: 'aal2' }
  assert.equal((await L.ws({ action: 'control-overview' }, { token: `${h}.${Buffer.from(JSON.stringify(up)).toString('base64url')}.${s}` })).status, 401)
  assert.equal((await L.ws({ action: 'control-overview' }, { token: c.owner.token })).body.code, 'MFA_REQUIRED')
  assert.equal((await L.api({ action: 'list-my-campaigns' }, { token: c.owner.token, origin: 'https://evil.example' })).status, 403)
})

test('school teacher: marks and bonuses only in the own class; the daily bonus cap holds under 30 parallel bonuses', opts, async () => {
  const c = await cast({ org_kind: 'school' })
  const adm = (op, args, who = 'owner') => L.api({ action: 'school-admin', campaign_id: c.A.id, op, args }, { token: c[who].token })
  const tch = (op, args, who = 'guide') => L.api({ action: 'school-teacher', campaign_id: c.A.id, op, args }, { token: c[who].token })
  assert.equal((await adm('teacher-set', { user_id: c.guide.id, can_mark: true, can_bonus: true })).status, 200)
  assert.equal((await adm('teacher-set', { user_id: c.viewer.id, can_mark: true, can_bonus: true }, 'manager')).status, 403, 'only the owner names teachers')
  assert.equal((await adm('task-mode', { mission_id: c.mA.id, mode: 'both', window_start: '', window_end: '' })).status, 200)
  const mark = async (p) => (await tch('mark', { items: [{ mission_id: c.mA.id, profile_id: p.profile_id }] })).body.results[0].state
  assert.equal(await mark(c.p2), 'FORBIDDEN', 'other class')
  assert.equal(await mark(c.pB), 'FORBIDDEN', 'campaign B')
  assert.equal(await mark(c.p1), 'MARKED')
  assert.equal((await tch('bonus', { profile_id: c.p2.profile_id, request_id: randomUUID(), points: 5, reason: 'כל הכבוד' })).status, 403)
  const cap = (await adm('state', {})).body.settings.bonus_student_daily
  const rs = await Promise.all(Array.from({ length: 30 }, () => tch('bonus', { profile_id: c.p1.profile_id, request_id: randomUUID(), points: cap, reason: 'מקביל' })))
  assert.equal(rs.filter((r) => r.status === 200).length, 1)
  assert.equal(await L.psql(`select coalesce(sum(delta),0) from gm_score_adjustments where profile_id='${c.p1.profile_id}' and reason not like 'חידון%'`), String(cap))
})
