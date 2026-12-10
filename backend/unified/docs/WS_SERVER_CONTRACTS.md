# WS-server contracts (Worker 1, 10.12.2026)

Status: **candidates, not applied anywhere but a disposable local PG16.** COMMERCIAL NO GO.
Every item below is a NEW candidate file (R52, R53, R54) with a drift guard, plus Edge code in
`campaign-api`, `snapshot-publisher`, `studio-editor`, `campaign-workspace`. Nothing works on staging until
the integrator applies the candidates in order and deploys the listed Edge functions (owner approval).

Rule for the frontend (unchanged, HANDOFF): **a control opens only when the server reports its field.**
Every new capability below has an explicit field to check. Missing field ⇒ control hidden / "בקרוב".

Apply order: `R52 → R53 → R54`. Each requires the one before it (R52 requires R51).

---------------------------------------------------------------------------------------------------

## 1. Public snapshot v2 (CDN object `snapshots-v2/<slug>.json`)

Built by `gm_public_snapshot_payload_v2` and re-filtered field by field in `snapshot-publisher`
(`curatedSnapshotV2`). Both had to change: until now the publisher **dropped** `campaign.levels`,
`campaign.personal_goal_enabled` and `campaign.double_hour` (R46/R48/R49 fields) — fixed in this branch.

### 1.1 `missions[]` — new fields

| field | type | since | meaning |
|---|---|---|---|
| `proof_mode` | `"NONE" \| "OPTIONAL" \| "REQUIRED"` | R52 | Only the proof **type** (owner decision 10.12). No path, hash, id, count or state of any proof is ever in the snapshot. |
| `points_per_step` | integer ≥ 0 | R52 | The points a task gives (public; the page shows `+N`). Was missing, so the live page showed `+0`. |
| `available_until` | ISO string \| `null` | R54 | Flash task end (`משימת בזק`). Reports after it are refused (`CAMPAIGN_NOT_ACTIVE`). `scheduled_from` (existing) is its start. |
| `quiz` | boolean | R54 | `true` = the server grades the answer (חידון). The choices are the `options` of the `choice` field `answer` in `field_schema`. The correct answer is **never** in the snapshot or any participant read before the answer is sent. |

Capability check: `'proof_mode' in mission`, `'available_until' in mission`, `'quiz' in mission`.

### 1.2 `campaign` — fields now actually published

| field | type | since | meaning |
|---|---|---|---|
| `levels` | array \| `[]` | R46 (publisher fix) | owner ranks, as before |
| `personal_goal_enabled` | boolean | R48 (publisher fix) | as before |
| `double_hour` | `{starts_at, ends_at}` \| `null` | R49 (publisher fix) | open or next double-hour window |
| `daily_challenge` | `null` \| `{multiplier:2, days:[{mission_id, starts_at, ends_at}]}` | R54 | אתגר יומי: today's and the next 2 campaign-local days. Client shows the entry whose `[starts_at, ends_at)` covers now. `null` = off or no eligible task. |
| `reward_shop` | boolean | R54 | the campaign's reward shop is switched on (catalog itself is credential-gated, see 3.3). |

Capability check: `'daily_challenge' in campaign`, `'reward_shop' in campaign`.

No participant data, no quiz key, no proof detail, no shop orders/wallets are in the snapshot.

---------------------------------------------------------------------------------------------------

## 2. Owner record (`campaign-api` action `get-admin-campaign` → `{campaign}`), R54

New keys on `campaign` (in addition to everything from R46/R48/R50):

```json
{
  "daily_challenge_enabled": false,
  "reward_shop_enabled": false,
  "capabilities": { "daily_challenge": true, "flash_tasks": true, "quiz": true, "reward_shop": true,
                    "studio_history_v1": true, "raffles": false, "wheel": false }
}
```

* `capabilities` is present only after R54. Missing ⇒ treat every new module as unavailable.
* `campaign-api` lowers two of them to `false` when their Edge flag is not set (project setting, owner's step):
  `reward_shop` needs `GIVEMITZ_R30_REWARD_SHOP_ENABLED=true`, `studio_history_v1` needs `GIVEMITZ_R28_STUDIO_HISTORY_ENABLED=true`.
  So the frontend can trust `capabilities.X === true` alone.
* `raffles` and `wheel` are always `false` (legal lock, P2302). There is no wheel module on the server.

`admin-mission-catalog` (`gm_admin_mission_catalog`) — each mission also carries
`available_until` (ISO|null) and `quiz` (boolean). Never the correct answer.

---------------------------------------------------------------------------------------------------

## 3. Modules

All scoring goes through the existing engine: `submissions` → `gm_approve` → `score_ledger`
(one row per approved report, immutable). No new score table. Multipliers are applied by the
existing BEFORE INSERT trigger family on `score_ledger` and audited in the existing
`score_ledger.gm_r33_bonus_base` column. **Multipliers never stack: max ×2.**

### 3.1 Daily challenge (אתגר יומי) — R54

Rule: when on, the campaign's active **special** tasks (`is_special=true`, ordered by created_at,id)
rotate one per campaign-local day (index = local date since 2000-01-01, mod count). A report
**sent** on a day for that day's task is worth ×2 when approved (approval may come later).
No schedule table, no cron.

Owner: `campaign-api` `admin-set-daily-challenge`
```json
→ {"action":"admin-set-daily-challenge","campaign_id":"<uuid>","on":true}
← 200 {"daily_challenge_enabled":true,"changed":true}
```
Errors: 400 INVALID_INPUT; 403 FORBIDDEN (not owner / campaign closed for changes);
409 MODULE_LOCKED (R54 not applied). A no-op write returns `changed:false` and writes nothing.
RPC: `gm_r54_set_daily_challenge(p_owner uuid, p_campaign uuid, p_on boolean) → jsonb` (service_role only).

To pick the tasks the owner marks tasks as special (existing `is_special` in `admin-save-draft-mission`).

### 3.2 Flash task (משימת בזק) — R54

A task open only inside a window. Start = `scheduled_from`, end = `available_until`.
Points are the task's own points (the owner sets them higher). No multiplier.

Owner: `campaign-api` `admin-flash-window`
```json
→ {"action":"admin-flash-window","campaign_id":"<uuid>","mission_id":"<uuid>","expected_version":3,
   "starts_at":"2026-12-11T18:00:00.000Z" | null, "ends_at":"2026-12-11T18:30:00.000Z" | null}
← 200 {"mission_id":"<uuid>","version":4,"scheduled_from":"…"|null,"available_until":"…"|null,"changed":true}
```
* `ends_at:null` clears the window (task is normal again); `starts_at:null` with an `ends_at` = starts now.
* Rules: `ends_at` in the future, `ends_at > starts_at`, window ≤ 7 days; campaign DRAFT/FREE_ACTIVE/LIVE.
* Errors: 400 INVALID_INPUT, 403 FORBIDDEN, 409 VERSION_CONFLICT (stale `expected_version`), 409 MODULE_LOCKED (no R54).
* Participant: a report after `available_until` → 409 `CAMPAIGN_NOT_ACTIVE` (SQLSTATE P2103 'Mission closed').
RPC: `gm_r54_flash_window(p_owner uuid,p_campaign uuid,p_mission uuid,p_version integer,p_starts timestamptz,p_ends timestamptz) → jsonb`.

### 3.3 Quiz (חידון) — R54

A quiz task = task with a private answer key. One answer per participant (a wrong answer also
uses the attempt — no guessing loop). Correct ⇒ approved at once (normal points through
`gm_approve`); wrong ⇒ rejected with reason `תשובה שגויה` (0 points).
The key lives in `gm_r54_quiz_keys` (RLS on, no grant to anon/authenticated, never in any public
or participant read).

Owner: `campaign-api` `admin-quiz`
```json
→ {"action":"admin-quiz","campaign_id":"<uuid>","op":"read","mission_id":"<uuid>"}
← 200 {"quiz":{"mission_id":"…","configured":true,"options":["א","ב","ג"],"correct":"ב","version":5,"locked":false}}

→ {"action":"admin-quiz","campaign_id":"<uuid>","op":"save","mission_id":"<uuid>","expected_version":4,
   "options":["א","ב","ג"],"correct":"ב"}
← 200 {"quiz":{…same shape…,"changed":true}}

→ {"action":"admin-quiz","campaign_id":"<uuid>","op":"clear","mission_id":"<uuid>","expected_version":5}
```
* `save` sets the task's `field_schema` to `[{"id":"answer","type":"choice","required":true,"options":[…]}]`,
  `repeat_mode` ONCE, `verify_mode` MANUAL (the grader decides), `task_kind` quiz, and bumps the task version.
* options: 2–6 strings, 1–80 chars each, unique, no `<>` or control chars; `correct` ∈ options.
* Needs `proof_mode` NONE. `locked:true` (and save/clear refused, 409 CONFLICT) once anyone answered.
* Errors: 400 INVALID_INPUT, 403 FORBIDDEN, 409 VERSION_CONFLICT / CONFLICT, 409 MODULE_LOCKED.
RPC: `gm_r54_quiz(p_owner uuid,p_campaign uuid,p_action text,p_mission uuid,p_version integer,p_options jsonb,p_correct text) → jsonb`.

Participant: `campaign-api` `participant-quiz-answer` (same credential as reporting)
```json
→ {"action":"participant-quiz-answer","campaign_id":"…","run_id":"…","mission_id":"…","profile_id":"…",
   "device_token":"<64 hex>","client_request_id":"<uuid>","answer":"ב"}
← 200 {"submission_id":"…","correct":true,"status":"APPROVED","points":30,"replayed":false}
```
* Goes through `gm_submit` (the one report path) with `quantity:1, answers:{answer}`; a retry with the
  same `client_request_id` returns the same result (`replayed:true`).
* Second, different attempt ⇒ 409 `DAILY_LIMIT_REACHED` (P2101). Run closed ⇒ 409 `CAMPAIGN_NOT_ACTIVE`.
* The response never contains the correct answer.
* A plain `submit-report` on a quiz task is graded the same way (the grader is a DB trigger).
RPC: `gm_r54_quiz_answer(p_campaign,p_run,p_mission,p_profile,p_credential_hash text,p_request uuid,p_answer text) → jsonb`.

### 3.4 Reward shop (חנות פרסים) — R30/R31 server, R54 exposure

Server existed (R30/R31). Missing for the frontend, now filled:
* public `campaign.reward_shop` (1.2), owner `reward_shop_enabled` + `capabilities.reward_shop` (2);
* the Edge gate is unchanged: `GIVEMITZ_R30_REWARD_SHOP_ENABLED=true` (project setting, owner's step) opens the
  routes in `campaign-api` (participant) and `campaign-workspace` (owner); `capabilities.reward_shop` reflects it.
  The per-campaign switch stays OFF by default (`shop-toggle`).
* a toggle or catalog change republishes the snapshot once.

Spending in the shop **never lowers ranking**: the wallet is `earned (score) − spent (orders)` and lives
only in `gm_r30_wallet`; leaderboards, totals and the snapshot read `gm_effective_score_ledger`, which
orders never touch (asserted in `tests/r54_modules_pg17.sql`).

Owner (campaign-workspace, existing, unchanged shapes): `shop-catalog`, `shop-toggle {enabled,version,confirmed:true}`,
`shop-save-item {id,name,description,points,stock,active,version,per_profile_limit?,image_request_id?,confirmed:true}`,
`shop-orders {after_id?,limit?}`, `shop-resolve {order_id,state:"FULFILLED"|"CANCELLED",confirmed:true}`.
Participant (campaign-api, existing): `participant-shop-view`, `participant-shop-buy {item_id,version,request_id,confirmed:true}`.
Errors: 409 MODULE_LOCKED when killed by env; 409 CONFLICT/400 as before.

### 3.5 Raffles and wheel — stay LOCKED

`gm_set_campaign_modules` with `daily_surprise_button|random_raffle|raffle_tickets = true` ⇒ P2302
(`MODULE_LOCKED`). Any `wheel` key ⇒ 22023 (`INVALID_INPUT`). Asserted again in `r54_modules_pg17.sql`.
`capabilities.raffles=false`, `capabilities.wheel=false`.

---------------------------------------------------------------------------------------------------

## 4. Studio history for schema-1 documents — R53

`studio-editor` actions `history-list` / `history-get` now serve **schema 1 and schema 2** documents
(5 versions per document, same author + group scope, same 12 MB campaign budget). Shapes unchanged:
```json
→ {"action":"history-list","campaign_id":"…","id":"<doc uuid>"}
← {"id":"…","current_version":7,"revisions":[{"version":6,"name":"…","saved_at":"…"}, …]}   (≤5, newest first)
→ {"action":"history-get","campaign_id":"…","id":"…","version":6}
← {"id":"…","current_version":7,"version":6,"name":"…","document":{…schema 1 or 2…}}
```
Gate: history no longer needs `GIVEMITZ_R4_STUDIO_V2_SAVE_ENABLED` (schema-2 saves). It still needs
`GIVEMITZ_R28_STUDIO_HISTORY_ENABLED=true` (project setting, owner's step); `capabilities.studio_history_v1` reflects it. Errors: 403 FORBIDDEN (not author/scope), 409 LIMIT_OR_CONFLICT
("revision no longer retained"), 400 INVALID_INPUT, 409 DISABLED (kill switch).
Versions saved **before** R53 was applied were not archived (only schema-2 was); history starts with the next save.

---------------------------------------------------------------------------------------------------

## 5. Paid activation (R50/R51, option A) — no change

Verified: option A is what R50+R51 do (see `evidence/unified/w1_paid_activation_review.txt`).
One mapping fix in `campaign-api`: `activate-paid` after the late period (`Paid activation period passed`,
23514) now answers 409 `CONFLICT` instead of 400 `INVALID_INPUT`.

## 6. Error codes (all existing in `campaign-api` ERROR_MESSAGES; no new code)

`INVALID_INPUT` 400 · `FORBIDDEN` 403 · `VERSION_CONFLICT` 409 · `CONFLICT` 409 · `MODULE_LOCKED` 409 ·
`CAMPAIGN_NOT_ACTIVE` 409 · `DAILY_LIMIT_REACHED` 409 · `RATE_LIMITED` 429 · `UNAVAILABLE` 503.
