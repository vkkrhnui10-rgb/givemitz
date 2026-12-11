# P2 worker E (participant): gamification truth, advanced tasks (R59), photo proof, participant area + PWA

Branch `claude/ws-participant` from `claude/integration` @ d09c352. Local only: no deploy, no Supabase cloud call, no secrets.
Local DB: disposable PG16 cluster `/tmp/pg16-participant` port 54354 (the repo's harness; the r35 preflight wants PG17, see below).

## What I ran (real output lines)

| check | command | result |
|---|---|---|
| types | `npx tsc -b` | `TSC_OK` (no output) |
| unit/UI | `npm test` | `Test Files  33 passed (33)` · `Tests  275 passed (275)` (base 244 + 31 new) |
| builds | `npm run build` / `build:public` / `build:staging` | `build=0` `public=0` `staging=0`; font check `OK: no Polin / Bingo font file` in all three |
| Edge/node | `cd backend/unified && node --test tests/*.test.mjs` | `# pass 581` `# fail 0` (base 573 + 8 new in `r59-participant.test.mjs`) |
| R59 DB | `psql … -f tests/r59_participant_proof_pg17.sql` on gm_tpl (all migrations + R3…R55 + R59) | `R59_DB_QA_PASS` |
| full pg suite | `PGSOCK=/tmp/pg16-participant PGPORT=54354 backend/unified/tools/w1b_r55/run_pg17_all.sh` | `TOTAL pass=32 fail=1 (campaigns left … 0)`; the one FAIL is `r35_creation_idempotency` refused by its own PG17 preflight (`column "active" does not exist`), identical to FINAL_ACCEPTANCE §1 (D11), not related to R59 |
| release verify | `python3 backend/operations/r34_verify_release.py` | `FAIL: CANDIDATE_SET_OR_ORDER` (expected: R59 is not in `r34_release_plan.json`; the integrator adds the line below) |

`dist-public/` was rebuilt by `build:public` and then restored to HEAD (not committed; it is the published artifact source).

## R59 (`backend/unified/supabase/candidates/r59_participant_proof_candidate.sql`)
- No existing function is redefined (guard checks R3/R54 present, R59 absent, and that `gm_submit_batch` still maps P2101/P2103).
- `gm_r59_mission_rules` (SOLO steps 1..10 / GROUP target / SHARED target / requires ≤3, no cycles, optimistic version, audit).
- BEFORE INSERT trigger `gm_r59_mission_rules_before_insert` on `submissions`: locked → P2103, finished → P2101. Every report
  still goes `gm_submit → gm_approve → score_ledger` (one engine); quiz answers (`gm_r54_quiz_answer`) are checked too.
- Reads: `gm_r59_participant_missions` (credential; own + own group + campaign totals; no names), `gm_r59_admin_mission_rules` (owner).
- Photo retention: `gm_r59_proof_policy()` = 30 days after the run ends + 1 h grace for unattached uploads; per-campaign
  delete-on-reject (`gm_r59_proof_settings`, owner, versioned); `gm_r59_proof_retention_claim(1..50)` marks DELETING with
  SKIP LOCKED and returns keys; `gm_r59_proof_retention_finish` marks DELETED. DELETING is never readable.
- pg17 test covers: owner-only + validation + version + cycle + quiz/once limits; lock until APPROVED (pending is not enough;
  per person; batch path code); steps (pending counts, rejected frees a step, each approved step scores once, same request id
  idempotent); group target closes for that group only; no-group locked; shared target; quiz unlocked by shared; clear;
  proof settings; reject + delete-on-reject → claim → unreadable → finish (idempotent); approved proof kept until 30 days
  after the run ends, then claimed; bounded claim; no anon/authenticated grants.

## Edge (not deployed)
- `campaign-api`: `participant-missions` (credential, hashed token, allowlisted fields, PGRST202 → 409 MODULE_LOCKED) and
  `admin-mission-rules` (verified owner bound, input validated before the RPC). Helpers in `_shared/mission-rules.mjs`.
- `campaign-proof`: `retention` (server-to-server only: `x-retention-key` = `GIVEMITZ_PROOF_RETENTION_KEY` ≥32 chars, constant
  time; deletes object, verifies 404, then finishes; failed rows stay DELETING and are retried next run) and `policy` (owner).
- `feature-policy.mjs` (backend source + vendored copy, byte-identical, MANIFEST updated `f550858127acda32…`): new `proofMode`
  gate for the owner's mission save with a photo mode; `proof` still needs `reportRecovery`. Resolves F1 option (b).

## Client
- Features tab: no "בקרוב" where the server provides (bonus → personal audited correction, People tab; double hour card;
  streak toggle = `streaks` module); live "הפתעה יומית" shown locked (DB keeps `daily_surprise_button` locked with raffles,
  P2302), never a toggle; raffles stay locked; advanced tasks "בקרוב" only when R59 is not reachable.
- Advanced tasks: owner editor (closed by default), list tags with progress; participant tags, locks (button disabled + reason),
  personal-area task groups; in-app note when a group/shared task completes.
- Photo proof: canvas compression (≤1600 px, ≤2 MP, PNG ≤2 MB for live because campaign-proof accepts only canonical PNG; JPEG
  0.8 preview in the demo), no EXIF/location; offline → nothing sent, auto retry on reconnect with the SAME request id and the
  SAME bytes; owner/guide viewer (object URL, revoked on close); minors' text (what, who, how long, what not to photograph).
- Participant area (MyArea), offline queue replay with the same id (demo + live), PWA (manifest, 4 icons drawn as shapes,
  app-shell-only service worker, `_headers` no-cache for sw.js/manifest), notification opt-in (in-app only).

## Not checked here
No real browser (no Chrome in this container): no visual pass at 360–414 px / desktop, no real camera, no real install prompt,
no real service-worker run. jsdom tests at a 375 px viewport only. Nothing was run against staging.
