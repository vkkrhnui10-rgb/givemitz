# Requests from worker "mcp" (phase 2) — for the integrator

Branch `claude/ws-mcp` (from `claude/integration` @ 42870aa). Evidence: `backend/unified/evidence/unified/p2_mcp.md`.

## Release plan (please add; I did not edit it)
Append to `backend/operations/r34_release_plan.json` → `candidates` (after R62):
```
{"path": "unified/supabase/candidates/r66_mcp_tools_candidate.sql", "sha256": "f2bd9e3a68833c6842a36aa125a26f59a0bf071961268e4128529c7e468183b0"}
```
and append `66` to `ORDER` in `backend/operations/r34_verify_release.py` (line 5). Tried locally with both edits: VERIFIED, 37 ordered candidates.
R66 redefines no function. Its drift guard checks md5 of `gm_s50_mcp_read` (= `403c3c78c2f7cedee7ddcf003ff5509e`, unchanged since
S50) and presence of R56/R57/R58/R30/S29/S42/S46/S50 objects.

## Shared-file edits (all additive, marked `ws-mcp`)
| file | edit |
|---|---|
| `src/api/contracts.ts` | `GiveMitzApi.mcpDrafts?: McpDraftsApi` (ws-mcp block before ws-infra) |
| `src/api/index.ts` | import `routedMcpDrafts`, `mcpDrafts: routedMcpDrafts(ready)` (undefined unless the build accepted `mcp-drafts`) |
| `src/api/live/liveAdapter.ts` | 2 imports; `...(accepted ? { mcpDrafts: createLiveMcpDrafts({ call: acct campaign-api, oauth: deps.session.oauth }) } : {})` |
| `src/api/live/session.ts` | `oauth: { details, approve, deny, grants, revoke }` (Supabase Auth OAuth 2.1 server, skipBrowserRedirect) |
| `src/App.tsx` / `src/lib/router.ts` | lazy `ClaudeConnectPage`, route `claudeConnect` (`#/connect/claude[/id]`), `?authorization_id=` → that route in `initialHash` |
| `src/lib/errors.ts` | `INVALID_REDIRECT` text |
| `src/pages/dashboard/DashboardPage.tsx` | lazy `ClaudeDrafts`, rendered above `Overview` on the overview tab |
| `src/pages/misc/CampaignsPage.tsx` | lazy `ClaudeDrafts` (account inbox) under the header |
| `src/features/glue/automationSuggestions.tsx` | pure `suggestAutomations` moved to new `automationRules.ts` (re-exported, same behaviour; glue tests green) |
| `package.json` | script `build:mcp-core` |
| `backend/unified/supabase/functions/campaign-api/index.ts` | import `handleMcpDraftsAction` + 3 lines after the ops routes (typeof guard) |
| `backend/unified/supabase/functions/givemitz-mcp/*` | core.mjs / index.ts rewritten around tools.mjs (S50 behaviour kept; fallback when R66 is absent) |
| `backend/unified/tests/s50-mcp.test.mjs` | harness answers the audited R66 entry; result text is now delimited (`unwrapData`); call count 2→3 (capabilities) |

## Generated file
`backend/unified/supabase/functions/_shared/generator-core.gen.mjs` is built from `src/features/generator` + `glue/automationRules.ts`
by `npm run build:mcp-core`. `tests/mcp-core-parity.test.ts` FAILS when it is stale: after any merge that touches the generator,
run `npm run build:mcp-core` and commit the result.

## Capability map
| capability | code | server | UI | integration | tests | blockers | remaining | evidence | commit |
|---|---|---|---|---|---|---|---|---|---|
| MCP read tools (8 new + 3 S50) | givemitz-mcp tools.mjs/core.mjs/index.ts | R66 gm_r66_mcp_call (+R56/R58/R30) | Claude connector | GIVEMITZ_MCP_* env | r66-mcp, s50-mcp, r66 pg17 | owner yes to deploy | deploy | p2_mcp.md | 171d797 |
| MCP draft tools (5) | tools.mjs + _shared/generator-core.gen.mjs | R66 gm_r66_mcp_draft_save | inbox | GIVEMITZ_MCP_DRAFT_CLIENT_IDS | r66-mcp, mcp-core-parity, r66 pg17 | owner: draft client id | deploy | p2_mcp.md | 171d797 |
| Audit + per-user rate limit | R66 gm_r66_mcp_calls / gm_r66_limit | R66 | – | – | r66 pg17, r66-mcp | – | schedule gm_r66_mcp_cleanup | p2_mcp.md | 171d797 |
| Inbox "טיוטות מ-Claude" | src/features/mcp/ClaudeDrafts.tsx, apply.ts, api/mcpDrafts.ts | R66 list/decide via campaign-api | dashboard + my campaigns | VITE_GM_ACCEPTED mcp-drafts | mcp-drafts.test.tsx | campaign-api redeploy | – | p2_mcp.md | 1cd7bf8 |
| Claude consent page | src/features/mcp/ClaudeConnectPage.tsx, session.ts oauth | Supabase Auth OAuth server | #/connect/claude | Authorization Path `/` | mcp-drafts.test.tsx (fake OAuth API) | OAuth server enable | real-flow test | p2_mcp.md | 1cd7bf8 |
| Owner steps (Hebrew) | docs/OWNER_STEPS_HE.md §10 | – | – | – | – | – | – | – | see branch |

## Owner questions
1. OK that drafts are allowed only for an OAuth client you list in `GIVEMITZ_MCP_DRAFT_CLIENT_IDS` (default: read only)?
2. Applied automations are created **paused** and boxes **inactive**: OK, or should Apply turn them on directly?
3. Limits: 60 calls / 5 min, 10 drafts / 10 min, 40 drafts a day per manager. OK?
