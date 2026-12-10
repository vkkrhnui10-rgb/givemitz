# Requests from claude/ws-server (Worker 1, server) to the integrator

## 1. Release plan (backend/operations/r34_release_plan.json) — append to `candidates`, in this order

```json
    {
      "path": "unified/supabase/candidates/r52_snapshot_proof_type_candidate.sql",
      "sha256": "7989a1b1f4dad61cb4d957800e5ed3f71c7b31e70b683ac9131657c3b7e5a6b8"
    },
    {
      "path": "unified/supabase/candidates/r53_studio_history_schema1_candidate.sql",
      "sha256": "98d5774159b1f1cac163eb82b5621c4e42f37f2b6ad4ca7aed725728b7884592"
    },
    {
      "path": "unified/supabase/candidates/r54_game_modules_candidate.sql",
      "sha256": "9fa3e4e1ce5fbae61d2d94a73f2cab57dea195f7f1908399739a6160a9be4c48"
    }
```
Positions 26, 27, 28 (after R51). Same JSON formatting as the file (indent 2).

And in `backend/operations/r34_verify_release.py` (not a worker file either):
```diff
-ORDER=(3,4,5,13,17,21,22,27,28,29,30,33,35,36,37,38,39,44,45,46,47,48,49,50,51)
+ORDER=(3,4,5,13,17,21,22,27,28,29,30,33,35,36,37,38,39,44,45,46,47,48,49,50,51,52,53,54)
```
Checked in a scratch copy: `VERIFIED SOURCE ONLY: 46 baseline migrations, 28 ordered candidates`. Until both edits land,
`python3 r34_verify_release.py` on this branch fails with CANDIDATE_SET_OR_ORDER (expected: 3 new files, plan not updated).

## 2. Staging (needs the owner's yes) — order

1. Apply R52 → R53 → R54 (each: drift guard passes on R51 state; local PG16 evidence in `backend/unified/evidence/unified/w1_*`).
   Expected staging md5 before R52: `gm_public_snapshot_payload_v2` = b23c9b7b0f7dc09a4ba38ea8282746de (state after R49/R51).
2. Deploy Edge functions changed on this branch: **campaign-api**, **snapshot-publisher**, **studio-editor**.
   (campaign-workspace, campaign-media, campaign-proof, campaign-seo, grow-make-billing, givemitz-mcp: unchanged by W1.)
   Either order is safe: campaign-api answers MODULE_LOCKED without R54; the publisher only publishes keys the SQL sends.
3. Run on staging inside BEGIN…ROLLBACK: r52_snapshot_proof_type, r53_studio_history_schema1, r54_modules, private_proof (now
   passes unchanged), e2e_flow_staging (now asserts schema-1 history), r28_history, r31_reward_shop, r50, r51.
   All of them pass locally on PG16 (see evidence). r54 uses gm_r49_double_hour start/stop inside the transaction (rolled back).

## 3. Owner settings (project settings = owner's own step, not done by W1)

- `GIVEMITZ_R28_STUDIO_HISTORY_ENABLED=true` → studio history (schema 1 and 2). No longer needs `GIVEMITZ_R4_STUDIO_V2_SAVE_ENABLED`.
- `GIVEMITZ_R30_REWARD_SHOP_ENABLED=true` → reward shop routes (owner in campaign-workspace, participant in campaign-api).
  Without them `capabilities.studio_history_v1` / `capabilities.reward_shop` are reported `false` and the UI keeps "בקרוב".

## 4. Frontend shared files (suggested, for the integrator / worker 2) — `src/api/live/mappers.ts`, `src/domain/app.ts`

Contract: `backend/unified/docs/WS_SERVER_CONTRACTS.md`. Minimal mapping so the live page stops showing `+0` and the new
modules unlock only when the server reports them:

```ts
// app.ts, interface Task: add
  proof?: 'none' | 'optional' | 'required'   // only the type; never proof details
  availableUntil?: string                    // flash task end (scheduled_from is the start)
  quiz?: boolean                             // server-graded; options = field_schema 'answer'.options
  quizOptions?: string[]

// mappers.ts, taskFromMission: add (points_per_step is now in snapshot v2, so `points` is real on the public page)
    proof: typeof m.proof_mode === 'string' ? (m.proof_mode.toLowerCase() as Task['proof']) : undefined,
    availableUntil: str(m.available_until) || undefined,
    quiz: m.quiz === true ? true : undefined,
    quizOptions: m.quiz === true ? ((Array.isArray(m.field_schema) ? (m.field_schema as J[]) : []).find((f) => f.id === 'answer')?.options as string[] | undefined) : undefined,
```
Features: `daily-challenge`, `flash`, `quiz` and `prizes`-shop are NOT module flags (adding module keys would break the
publisher's 21-key check). Use the owner record instead:
`available = campaign.capabilities?.daily_challenge === true` (likewise `flash_tasks`, `quiz`, `reward_shop`);
`enabled('daily-challenge') = campaign.daily_challenge_enabled === true`; toggle → `admin-set-daily-challenge {on}`.
Public page: daily challenge = `snapshot.campaign.daily_challenge.days.find(d => start<=now<end)?.mission_id` (×2),
shop entry visible when `snapshot.campaign.reward_shop === true`.
Errors used (all existing codes): MODULE_LOCKED, CONFLICT, VERSION_CONFLICT, CAMPAIGN_NOT_ACTIVE, DAILY_LIMIT_REACHED.

## 5. Note (no action needed now)

`backend/unified/integration/feature-policy.mjs` and its vendored copy `src/vendor/gm/integration/feature-policy.mjs` (legacy client,
not imported by the new `src/`) still tie `studioHistory` to `studioV2Save`. The server no longer does (R53 + studio-editor).
W1 left both copies identical and untouched; update both together if that client is used again.
