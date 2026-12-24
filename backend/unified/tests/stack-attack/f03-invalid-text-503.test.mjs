// F-03 (low, robustness): a free-text value with a NUL character or a lone UTF-16 surrogate (e.g. an emoji cut in half) makes
// PostgREST/Postgres refuse the JSON (PGRST102 / 22P05). campaign-api maps that unknown code to 503 UNAVAILABLE with
// "retry-after: 3" ("השירות אינו זמין זמנית. יש לנסות שוב"), so the app and any retry/outbox logic try again forever, and the
// monitoring counts an outage, instead of a 400 "פרטי הבקשה אינם תקינים".
// Expected failure today (todo). It flips when these codes map to 400 (failure() in campaign-api) or the Edge rejects such text first.
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import * as L from './lib.mjs'

test('F-03 text the database cannot store is a 400, not a 503 "try again"', { todo: 'F-03: NUL / lone surrogate in alias or campaign name returns 503 UNAVAILABLE', skip: await L.skipUnlessStack() }, async (t) => {
  const owner = await L.signup('f03')
  const A = await L.launched(owner)
  const en = (alias) => L.api({ action: 'enroll-participant', campaign_id: A.id, alias, group_id: A.rec.groups[0].id, challenge: 'local-test-token-' + Date.now(), enrollment_key: L.hex64() })
  const got = {}
  got.aliasNul = (await en('נועה\u0000')).status
  got.aliasLoneSurrogate = (await en('נועה \uD83D')).status
  got.campaignNameNul = (await L.api({ action: 'create-campaign', client_request_id: randomUUID(), draft: { name: 'קמפיין\u0000', org_kind: 'youth', competition: 'none', theme_key: 'midnight', duration_hours: 24, start_mode: 'now', goal: null, groups: [], tasks: [{ kind: 'good-deed', title: 'משימה', description: '', points: 1, repeat: 'unlimited', approval: 'MANUAL', special: false }], description: '', name_privacy: 'hidden' } }, { token: owner.token })).status
  t.diagnostic(JSON.stringify(got))
  assert.deepEqual(got, { aliasNul: 400, aliasLoneSurrogate: 400, campaignNameNul: 400 })
})
