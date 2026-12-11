# p2-city (ws-city): city campaigns ("מבצע עירוני") — requests for the integrator and the owner

## Release-plan line (add after R66 in backend/operations/r34_release_plan.json → candidates)
```json
{"path": "unified/supabase/candidates/r67_city_campaigns_candidate.sql", "sha256": "4fd484e695049edd222f6a6ba57360d97bdd79c194cf558c26d506d968e2e5d4"}
```
(`r34_verify_release.py` reports `CANDIDATE_SET_OR_ORDER` until it is added: expected.)

## Shared-file edits (all small, additive, marked ws-city)
| File | Edit |
|---|---|
| `src/api/contracts.ts` | appended `GiveMitzApi.city?: CityApi` block |
| `src/api/index.ts` | import `routedCity` + `city: routedCity(ready)` |
| `src/api/live/liveAdapter.ts` | import `createLiveCity` + `city: createLiveCity({account, projectUrl, fetchImpl})` |
| `src/config/live.ts` | `accepted.city` (VITE_GM_ACCEPTED token `city`) |
| `src/App.tsx` | 5 lazy routes (hub, manage, join, public board, TV) |
| `src/lib/router.ts` | routes `#/city`, `#/city/<id>`, `#/city-join[/<code>]`, `#/cv/<slug>`, `#/cv/<slug>/tv` |
| `src/lib/errors.ts` | appended a ws-city error-text block (11 codes) |
| `src/features/ops/InsightsTab.tsx` | sub-tab "מבצע עירוני" (lazy `CityUnitPanel`) |
| `src/pages/campaign/CampaignPage.tsx` | `<CityBadge>` under the description in the hero |
| `src/pages/misc/CampaignsPage.tsx` | "מבצע עירוני" button (only where the feature is available) |
| `src/pages/generator/GeneratorPage.tsx` | `<CityDraftCard>` after the automation preview |
| `src/features/generator/library.ts` | 3 library templates (ws-city block) |
| `backend/unified/supabase/functions/campaign-api/index.ts` | import + one guarded `handleCityAction` call after the ops routes |
| `backend/unified/supabase/functions/snapshot-publisher/index.ts` | city wave after the campaign wave, behind `GIVEMITZ_CITY_SNAPSHOTS_ENABLED=1` (dynamic import of `_shared/city.mjs`; off = unchanged response) |
| tests: `tests/ops.test.tsx`, `tests/generator-schema.test.ts`, `tests/generator-ui.test.tsx` | expected lists +3 templates / +1 sub-tab |

New files: `backend/unified/supabase/candidates/r67_city_campaigns_candidate.sql`, `backend/unified/tests/r67_city_campaigns_pg17.sql`,
`backend/unified/tests/r67-city.test.mjs`, `backend/unified/supabase/functions/_shared/city.mjs`, `backend/unified/tools/r67/explain_city_150.sql`,
`src/api/city.ts`, `src/api/demoCity.ts`, `src/api/live/city.ts`, `src/features/city/*`, `tests/city.test.tsx`, evidence `p2_city.md` + `p2_city_explain_150.txt`.

## Capability map
| capability | code | server | UI | integration | tests | blockers | remaining | evidence | commit |
|---|---|---|---|---|---|---|---|---|---|
| City campaign (create/edit/publish/end, 4 modes) | `api/city.ts`, `features/city/CityHubPage`, `CityForm`, `CityManagePage` | R67 `gm_r67_city_admin` | hub + dashboard | campaign-api `city-admin` | pg17 §1,4,7,8; vitest flow | R67 not applied; token `city` not set | owner pricing/entitlement (Q1) | p2_city.md | see branch |
| Invites by code/link (hash only) + join status | `CityManagePage` UnitsTab, `newInviteCode/inviteHash` | `invite`, `invite-revoke`, `member-*` | code shown once + link + QR + WhatsApp | same | pg17 §2,3; vitest | same | — | p2_city.md | |
| Unit join with explicit consent (two-step, audited, revocable) | `CityJoinPage`, `CityUnitPanel`, `text.ts CONSENT` | `gm_r67_unit` preview/join/status/leave | join page + dashboard › נתונים › מבצע עירוני | campaign-api `city-unit` | pg17 §3,7; vitest (button disabled until consent) | same | consent text review by owner/legal (Q3) | p2_city.md | |
| Isolated per-unit aggregates, incremental | `demoCity` (demo), R67 deltas/counters | triggers + `gm_r67_fold`/`reconcile` | board | — | pg17 §4,5 (exact vs direct, isolation) | same | — | p2_city.md, explain | |
| Fair normalisation (per participant + minimum, per capita, none; metric choice) | `computeBoard`, `Fairness` | `gm_r67_board` | fairness line on every board | — | pg17 §4; vitest | — | — | | |
| Public city board + TV screen (rotating, readable from far) | `CityPublicPage`, `CityScreenPage` | `gm_r67_claim/payload/complete` | `#/cv/<slug>`, `#/cv/<slug>/tv` | snapshot-publisher city wave (flag) | node publisher test; vitest + axe | `GIVEMITZ_CITY_SNAPSHOTS_ENABLED=1` on the publisher | — | p2_city.md | |
| City badge on the unit's campaign page | `CityBadge` | badges queue in R67 | hero badge | publisher writes `city-badges/<id>.json` | node publisher test | same flag | see Q5 | | |
| Consolidated CSV, city messages | `boardCsv`, MessagesTab | `export`, `message-*` | dashboard | — | pg17 §6,8 | — | — | | |
| Generator "מבצע עירוני" templates | `generatorCity.tsx`, `library.ts` | (none: the city section is not a blueprint key; R57 key list stays closed) | card on the generator result → hub prefilled | — | vitest | — | — | | |
| Demo | `demoCity.ts` (labelled; example city `city-demo000000` with made-up schools) | — | everywhere "הדגמה/לדוגמה" | — | vitest | — | — | | |

## To turn it on (operator, after acceptance)
1. Apply R67 (after R66). 2. Redeploy `campaign-api` and `snapshot-publisher`; set `GIVEMITZ_CITY_SNAPSHOTS_ENABLED=1` on the
publisher. 3. Build the web app with `VITE_GM_ACCEPTED=…,city`. Without (3) no live control is shown; without (1) every route
answers MODULE_LOCKED and the UI says "not connected"; without (2's flag) boards are not published.

## Not done / known limits
* No visual screenshots: the sandbox has no browser binary (Playwright download refused by the network). Layout verified by
  jsdom + axe (no serious/critical violations on join, organiser, public board, TV) and by CSS review for 360 px and desktop.
* Takedown of a city's public objects (`cities/<slug>.json`) is not wired into the existing revocation purge: an ended city's
  board simply stops being refreshed (readable for 7 days by the client's freshness rule). An explicit "remove the public board"
  action would need a purge path like `gm_claim_public_revocations`.
* Live badge: one CDN GET per campaign page view (cached 10 min per tab); most campaigns get a 404. If storage 404s are not
  CDN-cached, a `city` flag inside the campaign's own v2 snapshot would remove that read (needs the snapshot owner).
* A transferred unit campaign (R58 transfer) keeps its city membership; the new owner can leave (see Q4).
* "Open competition between all participants" is implemented as open competition between ALL units of any kind (schools,
  movements, communities). A city-wide leaderboard of individual people is deliberately not built: it would expose minors'
  names across organisations without each unit's consent model (see Q2).

## Questions for the owner
1. Who may open a city campaign, and is it paid (a city plan / per-unit price)? Today: any signed-in account, up to 5 active.
2. Do you want a city-wide individual leaderboard ever? It needs every unit to opt in to names and parental consent rules.
3. Please review the consent text (`src/features/city/text.ts`, version `city-consent-v1`); any change = new version.
4. When a unit campaign changes owner, should its city membership pause until the new owner re-consents?
5. Should the unit badge also show the unit's current place in the city (it is static now: city name + link)?
