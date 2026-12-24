// A full cast on the local stack: owner A + campaign A (2 groups, a manual task), co-manager, guide of group 1, viewer,
// participants in each group, a pending report from each; and an unrelated owner B with campaign B and its participant.
import { randomUUID } from 'node:crypto'
import * as L from './lib.mjs'

export async function invite(owner, campaign, member, role, group = null) {
  const perms = { manager: ['coach', 'read', 'review', 'studio'], guide: ['read', 'review'], viewer: ['read'] }[role]
  const i = await L.ws({ action: 'team-invite', campaign_id: campaign, email: member.email, role, group_id: group, permissions: perms }, { token: owner.token })
  if (i.status !== 200 || !/^[0-9a-f]{64}$/.test(i.body.invite_token)) throw new Error('invite failed ' + i.status + JSON.stringify(i.body))
  return i.body
}
export async function accept(member, token) {
  const a = await L.ws({ action: 'team-accept', invite_token: token }, { token: member.token })
  if (a.status !== 200) throw new Error('accept failed ' + a.status + JSON.stringify(a.body))
  return a.body
}
export async function report(p, missionId, request = randomUUID()) {
  const r = await L.api({ action: 'submit-report', ...L.cred(p), mission_id: missionId, client_request_id: request, quantity: 1, answers: { quantity: 1 } })
  if (r.status !== 200) throw new Error('report failed ' + r.status + JSON.stringify(r.body))
  return r.body.submission_id
}
export async function missions(owner, campaign) {
  const r = await L.api({ action: 'admin-mission-catalog', campaign_id: campaign }, { token: owner.token })
  return r.body.catalog.missions
}

export async function cast(over = {}) {
  const [owner, ownerB, manager, guide, viewer, stranger] = await Promise.all(['ownA', 'ownB', 'mgr', 'guide', 'view', 'str'].map(L.signup))
  const A = await L.launched(owner, over), B = await L.launched(ownerB)
  const [g1, g2] = [...A.rec.groups].sort((a, b) => a.name.localeCompare(b.name, 'he'))
  for (const [m, role, g] of [[manager, 'manager', null], [guide, 'guide', g1.id], [viewer, 'viewer', null]]) await accept(m, (await invite(owner, A.id, m, role, g)).invite_token)
  const [mA] = await missions(owner, A.id), [mB] = await missions(ownerB, B.id)
  const p1 = await L.enroll(A.id, 'אחד ' + L.uniq(), g1.id), p2 = await L.enroll(A.id, 'שתיים ' + L.uniq(), g2.id), pB = await L.enroll(B.id, 'זר ' + L.uniq(), B.rec.groups[0].id)
  return { owner, ownerB, manager, guide, viewer, stranger, A, B, g1, g2, mA, mB, p1, p2, pB }
}
