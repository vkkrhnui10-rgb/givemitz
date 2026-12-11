# P2 worker B (generator) — requests for the integrator

Branch `claude/ws-generator`. Evidence: `backend/unified/evidence/unified/p2_generator_templates_duplication.md`.

## Release plan line (please add to `backend/operations/r34_release_plan.json`, candidates, after R55/R56)
```json
{"path": "unified/supabase/candidates/r57_templates_duplication_candidate.sql", "sha256": "29fa229d7f96a302c1c2efe43b0b5e92930476df282fb341941640a2bed6fcb6"}
```
R57 redefines NO function (only new tables/functions); it calls the canonical ones and checks they exist.
Ordering: needs R3, R30, R33, R35, R39, R46, R48, R54 (all ≤ R55). Independent of R56.

## Shared-file edits (all additive, marked `ws-generator`)
| file | edit |
|---|---|
| `src/api/contracts.ts` | end of file: `import type { GeneratorApi }` + interface merge `GiveMitzApi { generator?: GeneratorApi }` |
| `src/api/demoAdapter.ts` | 1 import + `generator: createDemoGenerator(() => demoAdapter)` after `studio:` |
| `src/api/live/liveAdapter.ts` | 1 import + `generator: createLiveGenerator({ call, accepted })` after `studio:` |
| `src/App.tsx` | 3 lazy routes (GeneratorPage, PackPage, DuplicatePage) + 3 render lines |
| `src/lib/router.ts` | routes `#/new`, `#/pack/:id`, `#/duplicate/:id` |
| `src/config/live.ts` | accepted token `generator` (`VITE_GM_ACCEPTED=...,generator`) |
| `src/lib/errors.ts` | block of 6 Hebrew error texts (FORBIDDEN, MODULE_LOCKED, TEMPLATE_LIMIT, …) |
| `backend/unified/supabase/functions/campaign-api/index.ts` | 1 import; 1 line after `callerUser`: actions matching `^(generator|plan|template|duplicate)-` go to `_shared/campaign-generator.mjs` |
| `src/pages/misc/CampaignsPage.tsx` (+misc.css) | "קמפיין מטקסט חופשי" button; per-campaign links: advanced duplicate (only when the server offers it) and message pack |
| `src/pages/start/StartPage.tsx` (+start.css) | step 1: one link "או: כתבו במילים שלכם…" → `#/new` |

## Capability map
| capability | code | server | UI | integration | tests | blockers | remaining | evidence | commit |
|---|---|---|---|---|---|---|---|---|---|
| Smart generator (rules provider, `CampaignDraftProvider`) | `src/features/generator/*` | none (client, zero cost) | `#/new` | save = `api.campaigns.create` (s39/R35) + existing update/modules/brand APIs | parser 54, schema 16, ui 5 | — | browser check | evidence §Web app | efeb1bd+ |
| Plan sections (boxes plan, message pack, flyer briefs, certificate, daily plan, planned double hours) | `api/generator.ts`, `live/generator.ts`, `demoGenerator.ts` | R57 `gm_r57_plan` (double hours via R33) | saved with the draft; `#/pack/:id` | `plan-read/plan-save` | pg17 R57, node, vitest | R57 apply + `generator` token | — | R57_DB_QA_PASS | |
| AI draft adapter | `_shared/generator-ai.mjs`, `aiProvider()` | Edge flag `GIVEMITZ_GENERATOR_AI_ENABLED` + `..._AI_URL` + `..._AI_KEY` (all unset) | checkbox shown only when the server reports `ai:true` | `generator-ai-draft` | node (off, validation, no key leak) | owner approval, provider choice | prompt/schema for a real model | node r57-generator | |
| Ready library (15) | `features/generator/library.ts` | none | `#/new` → ספריית קמפיינים | same engine | schema tests (all 15 valid) | — | content review by owner | | |
| Owner templates | `generator.ts` | R57 `gm_r57_template_*` (50/owner, owner-scoped) | `#/new` → התבניות שלי, save buttons | `template-*` | pg17, vitest | R57 apply + token | org-shared templates (later) | | |
| Advanced duplication | `DuplicatePage.tsx` | R57 `gm_r57_duplicate_preview/_campaign` (atomic, idempotent via R35 receipts, audited, owner only) | `#/duplicate/:id` | `duplicate-*` | pg17 (isolation, no PII/staff, re-base, audit), vitest demo + UI | R57 apply + token | staff copy (no permission path; refused) | | |
| Message pack + certificates | `PackPage.tsx`, `messages.ts` | reads R57 plan; falls back to campaign settings (labelled) | `#/pack/:id` copy / WhatsApp / text file / print | — | ui test | — | — | | |
| text → design seam for the studio | `features/generator/textToDesign.ts` | none | (studio, later) | `textToDesign(sentence)` | schema test | studio owner | wire into studio | | |

## Owner questions
1. AI adapter: approve turning it on? It needs a provider choice, an Edge secret and a cost/rate decision. It stays OFF.
2. Staff copy on duplication: today it is refused (no permission path). Do you want "copy team roles as pending invites the owner must resend"? (would need a new server path)
3. Free plan is 3 days; a "שבוע" request is saved as a 72-hour draft with a note to extend through the paid flow. OK, or should the generator ask before saving?
4. Library texts (15 templates, especially memorial / for the sick / emergency): please review the wording.
5. Surprise boxes are stored as a plan (fixed content per level, no chance, not purchasable). Worker A's capability applies them later.

## Integration notes
- Studio (not touched): flyer briefs are stored in the R57 plan (`plan.flyers`: type, headline, sub, badge, palette, mood).
  The studio can read them and/or call `textToDesign(sentence)` → `{occasion, palette{bg,accent,ink}, headline, numbers[], mood, emoji, studioTheme}`.
  The generator only sets the brand-kit palette through the existing `api.studio.saveBrand` when the campaign has none.
- Boxes (worker A): `plan.boxes = {schema:1, applied:false, unlockBy:'level', items:[{level, levelName, title, reveal, content}]}`.
- `dist-public` was not committed (rebuild at integration).
- Pre-existing: `r35_creation_idempotency_pg17.sql` fails in `run_pg17_all.sh` with and without R57 (needs its own PG17 db name).
