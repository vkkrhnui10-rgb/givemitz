// Role × action matrix against the real local stack. Each cell is a real HTTP call; per-cell state (a fresh pending report,
// a fresh request id) is created so one role's success never changes another role's result.
import { randomUUID } from 'node:crypto'
import * as L from './lib.mjs'
import { report, invite } from './fixture.mjs'

export const ROLES = ['anon', 'stranger', 'ownerB', 'viewer', 'guide', 'manager', 'owner']
const A = (c) => c.A.id
// [name, endpoint, build(ctx) -> body]   (endpoint: api | ws)
export const ACTIONS = [
  ['get-admin-campaign', 'api', (c) => ({ action: 'get-admin-campaign', campaign_id: A(c) })],
  ['admin-mission-catalog', 'api', (c) => ({ action: 'admin-mission-catalog', campaign_id: A(c) })],
  ['admin-list-participants', 'api', (c) => ({ action: 'admin-list-participants', campaign_id: A(c), limit: 50 })],
  ['team-dashboard', 'ws', (c) => ({ action: 'team-dashboard', campaign_id: A(c) })],
  ['team-participants', 'ws', (c) => ({ action: 'team-participants', campaign_id: A(c) })],
  ['team-queue', 'ws', (c) => ({ action: 'team-queue', campaign_id: A(c) })],
  ['team-list', 'ws', (c) => ({ action: 'team-list', campaign_id: A(c) })],
  ['team-invite', 'ws', (c) => ({ action: 'team-invite', campaign_id: A(c), email: `x-${L.uniq()}@example.com`, role: 'viewer', group_id: null, permissions: ['read'] })],
  ['approve (own group)', 'api', async (c) => ({ action: 'approve-submission', campaign_id: A(c), submission_id: await report(c.p1, c.mA.id) })],
  ['approve (other group)', 'api', async (c) => ({ action: 'approve-submission', campaign_id: A(c), submission_id: await report(c.p2, c.mA.id) })],
  ['approve batch (other group)', 'api', async (c) => ({ action: 'approve-submissions-batch', campaign_id: A(c), submission_ids: [await report(c.p2, c.mA.id)] })],
  ['reject (other group)', 'api', async (c) => ({ action: 'reject-submission', campaign_id: A(c), submission_id: await report(c.p2, c.mA.id), reason: 'לא מתאים' })],
  ['adjust score', 'api', (c) => ({ action: 'admin-adjust-score', campaign_id: A(c), run_id: c.p1.run_id, profile_id: c.p1.profile_id, request_id: randomUUID(), delta: 5, reason: 'תיקון בדיקה' })],
  ['assign group', 'api', (c) => ({ action: 'admin-assign-group', campaign_id: A(c), profile_id: c.p2.profile_id, group_id: c.g2.id })],
  ['update campaign name', 'api', async (c) => { const r = await L.api({ action: 'get-admin-campaign', campaign_id: A(c) }, { token: c.owner.token }); return { action: 'admin-update-campaign', campaign_id: A(c), expected_version: r.body.campaign.version, patch: { description: 'שינוי ' + L.uniq() } } }],
  ['quiz key read', 'api', (c) => ({ action: 'admin-quiz', campaign_id: A(c), mission_id: c.mA.id, op: 'read' })],
  ['live quiz list', 'api', (c) => ({ action: 'admin-live-list', campaign_id: A(c) })],
  ['tickets grant', 'api', (c) => ({ action: 'admin-tickets-grant', campaign_id: A(c), run_id: c.p1.run_id, profile_id: c.p1.profile_id, request_id: randomUUID(), tickets: 1, reason: 'בדיקה' })],
  ['staff tickets grant (own group)', 'api', (c) => ({ action: 'staff-tickets-grant', campaign_id: A(c), run_id: c.p1.run_id, profile_id: c.p1.profile_id, request_id: randomUUID(), tickets: 1, reason: 'בדיקה' })],
  ['boxes list', 'api', (c) => ({ action: 'admin-boxes', campaign_id: A(c) })],
  ['tehillim settings', 'api', (c) => ({ action: 'admin-tehillim-get', campaign_id: A(c) })],
  ['modules read', 'api', (c) => ({ action: 'admin-get-modules', campaign_id: A(c) })],
  ['story read', 'api', (c) => ({ action: 'admin-get-story', campaign_id: A(c) })],
  ['results preview', 'ws', (c) => ({ action: 'results-preview', campaign_id: A(c) })],
  ['studio draft options', 'ws', (c) => ({ action: 'studio-draft-options', campaign_id: A(c) })],
  ['analytics', 'api', (c) => ({ action: 'ops-analytics', campaign_id: A(c) })],
  ['school stats', 'api', (c) => ({ action: 'school-stats', campaign_id: A(c) })],
  ['team-revoke (viewer)', 'ws', (c) => ({ action: 'team-revoke', campaign_id: A(c), user_id: c.viewer.id })],
]

export const tokenOf = (c, role) => role === 'anon' ? undefined : c[role].token
/** One real call. Returns a short outcome: the HTTP status, plus the per-item result for the batch approval (always 200). */
export async function cell(c, [, ep, build], role) {
  const body = await build(c)
  const r = await (ep === 'ws' ? L.ws : L.api)(body, { token: tokenOf(c, role) })
  const item = Array.isArray(r.body?.results) && body.action === 'approve-submissions-batch' ? ':' + r.body.results[0]?.status : ''
  return { status: r.status, code: r.body?.code ?? '', body: r.body, out: String(r.status) + item }
}

// Observed on the local stack 2026-12-23 (all of these are the intended rules; a change here is a permission change).
// "200:REJECTED" = the batch answered, but the report stayed pending (the per-item status for "not allowed").
const D = '403', U = '401'
export const EXPECTED = {
  'get-admin-campaign': [U, D, D, D, D, D, '200'],
  'admin-mission-catalog': [U, D, D, D, D, D, '200'],
  'admin-list-participants': [U, D, D, D, D, D, '200'],
  'team-dashboard': [U, D, D, '200', '200', '200', '200'],
  'team-participants': [U, D, D, D, '200', '200', '200'],
  'team-queue': [U, D, D, D, '200', '200', '200'],
  'team-list': [U, D, D, D, D, D, '200'],
  'team-invite': [U, D, D, D, D, D, '200'],
  'approve (own group)': [U, D, D, D, '200', '200', '200'],
  'approve (other group)': [U, D, D, D, D, '200', '200'],
  'approve batch (other group)': [U, '200:REJECTED', '200:REJECTED', '200:REJECTED', '200:REJECTED', '200:APPROVED', '200:APPROVED'],
  'reject (other group)': [U, D, D, D, D, '200', '200'],
  'adjust score': [U, D, D, D, D, D, '200'],
  'assign group': [U, D, D, D, D, D, '200'],
  'update campaign name': [U, D, D, D, D, D, '200'],
  'quiz key read': [U, D, D, D, D, D, '200'],
  'live quiz list': [U, D, D, D, D, '200', '200'],
  'tickets grant': [U, D, D, D, D, '200', '200'],
  'staff tickets grant (own group)': [U, D, D, D, '409', D, D],
  'boxes list': [U, D, D, D, '200', '200', '200'],
  'tehillim settings': [U, D, D, '200', '200', '200', '200'],
  'modules read': [U, D, D, D, D, D, '200'],
  'story read': [U, D, D, D, D, D, '200'],
  'results preview': [U, D, D, D, D, D, '200'],
  'studio draft options': [U, D, D, D, D, '200', '200'],
  'analytics': [U, D, D, '200', '200', '200', '200'],
  'school stats': [U, D, D, D, D, D, '200'],
  'team-revoke (viewer)': [U, D, D, D, D, D, null], // the owner's own revoke is checked last (it would remove the viewer)
}
