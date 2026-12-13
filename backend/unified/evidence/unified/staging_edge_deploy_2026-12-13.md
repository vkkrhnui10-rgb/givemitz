# Staging Edge deploy, 2026-12-13 (givemitz-staging, npzqmbtnmmdonupjpvlz only)

Branch claude/integration, HEAD 4c1980e. Times UTC (09:23–09:47). No other project was touched.

## Approval
Question to the owner: "לפרוס ל-staging את פונקציות השרת המעודכנות של GiveMitz?" (option: "לפרוס ל-staging: אפרוס 5 פונקציות מעודכנות ו-4 חדשות, אחת אחת, ואבדוק כל אחת").
Answer, 2026-12-13T09:22:30Z, in his own words: "לפרוס ל-staging". Scope: deploying these 9 functions' code from the branch, plus read-only checks. Nothing else.

## Checks before deploy (all passed)
`npx tsc -b` OK · `node --test tests/*.test.mjs` 688/688 · `python3 backend/operations/r34_verify_release.py` exit 0 (41 ordered candidates, no SQL executed).

## Method
Files per function = its folder + every file reachable through relative imports (transitive resolver, cross-checked with grep). Each file sent verbatim. Read-back with get_edge_function was saved to a file and hashed against git by script (no eyeballing). All functions verify_jwt=false, like every existing GiveMitz function on staging: each one checks the caller itself (JWT via auth.getUser + first-party claims, device credential, HMAC/retention key), and campaign-seo is a public page renderer. No import_map. Layout: folder paths (`<fn>/index.ts`, `_shared/...`) with entrypoint `<fn>/index.ts`; grow-make-billing kept its single-file layout (`index.ts`). snapshot-publisher moved from single-file to folder layout because it now imports `../_shared/city.mjs`.

## Result per function

| Function | Version | Files | sha256 | verify_jwt |
|---|---|---|---|---|
| campaign-seo | new → v1 | 2 | ALL MATCH | false |
| campaign-proof | new → v1 | 3 | ALL MATCH | false |
| commerce-api | new → v1 | 4 | ALL MATCH | false |
| platform-admin | new → v1 | 3 | ALL MATCH | false |
| grow-make-billing | v5 → v6 | 1 | ALL MATCH | false |
| snapshot-publisher | v16 → v17 | 2 | ALL MATCH | false |
| campaign-workspace | v10 → v11 | 10 | ALL MATCH | false |
| campaign-api | v27 (unchanged) | 13 | NOT DEPLOYED in this session | — |
| givemitz-mcp | v3 (unchanged) | 5 | NOT DEPLOYED in this session | — |

Per-file sha256 (branch = read-back):

### campaign-seo
- campaign-seo/index.ts `969a6e94de019634ea7a64f4efef04c14bdcffc2d4419d505877680d17c4e092` MATCH
- _shared/seo-core.mjs `06e30ae5971ae59a1b9836f07ca3d961dc218bb9b47ac16fcd0e031e61ad55e7` MATCH
ALL MATCH
### campaign-proof
- campaign-proof/index.ts `4c512c7c3efb2ec4ba9f10e51f753e14d12d54a8c3b91c61a9292f8ab8e6a8a9` MATCH
- _shared/abuse-guard.mjs `6ba9a81938d249857f5e73d98eb0cc98277b1847dfde0c5606e238c3d8ef4d0e` MATCH
- campaign-proof/core.mjs `a0eb6332f4048bd7eb52717c607641af588de5fc0692b396ea052304c4dae74c` MATCH
ALL MATCH
### commerce-api
- commerce-api/index.ts `3cb3da3d4ab7bb4e9140e225f329597e667b55249b2344d733b892d51f4ed004` MATCH
- _shared/abuse-guard.mjs `6ba9a81938d249857f5e73d98eb0cc98277b1847dfde0c5606e238c3d8ef4d0e` MATCH
- commerce-api/core.mjs `37c4e5321c47f1b600463efa17d24aad0c514407a4079b8230621341d02845e9` MATCH
- _shared/r60-edge.mjs `559ff8b636fae4d6c1ce212c8942251b87466b2715fb2a7dac0c53ad1962739e` MATCH
ALL MATCH
### platform-admin
- platform-admin/index.ts `a8da949f4954cc459735a16ce91c57f05faee5d21bc5371fbb1e5c04fe7f5782` MATCH
- platform-admin/core.mjs `a967a9c10e9a60bdba73b010d48fd4b46bb9b7f1441bbea2c20c4b4a86d342f6` MATCH
- _shared/r60-edge.mjs `559ff8b636fae4d6c1ce212c8942251b87466b2715fb2a7dac0c53ad1962739e` MATCH
ALL MATCH
### grow-make-billing
- grow-make-billing/index.ts `5f21980f42b086112cf63dd5753a4b27e5d3b7b1555aa9b54a3c4df223123e0e` MATCH
ALL MATCH
### snapshot-publisher
- snapshot-publisher/index.ts `6f9caff45dc44c1ebd37d669f2dd570ada319bf5d0875a142e1bb602d8563eaa` MATCH
- _shared/city.mjs `f9addb81733833c6cd0b786c69291fe9874a98316f55bcd22db98897689eabf3` MATCH
ALL MATCH
### campaign-workspace
- campaign-workspace/index.ts `2e94f03a3d429bb8561dceab1edbf162271b8b63243b4b738b36d68af243d2d1` MATCH
- campaign-workspace/messages.mjs `a01b0729104f8b622e044ac27d93f9c72cbc6fce3dcdd2f778a86970b0fd29bc` MATCH
- campaign-workspace/publication.mjs `12ab243ac09d0360e7448b2508b7345b538ec58bc9129bd52a3b3845fd42fbf0` MATCH
- campaign-workspace/core.mjs `a4071c7aad1527b13e7d75f6a67ec60355795b1e399fdbdb25c5eec38e5c9a69` MATCH
- campaign-workspace/daily-raffle.mjs `b56910b46ac1d65f01cbb4ada79ca0b88b274aef0be7cea8118fb913c2589ab1` MATCH
- _shared/raffle-awards.mjs `d7e6855c8025421ffbbfbff91ce29a9066f8d382da44dd969e6ffaa812047334` MATCH
- _shared/raffle-sample.mjs `bda9efd9bb2a5d25688df27b7f5ed2cd3b745b66a8b6517d0add1665a9b8c6c1` MATCH
- _shared/reward-shop.mjs `c78735e19aecc07ca2b17c07f7736b329168f6df9348037a7a19dc33b0d365d6` MATCH
- _shared/bonus-windows.mjs `76b5d7b72cf0c8bd5476740bf575bc44be7c72f4448843a84026983311aebdd3` MATCH
- campaign-workspace/final-raffle.mjs `0c31aef2837aa127084b146f560a94f21db48c89fc2999b7bedc593536e246f9` MATCH
ALL MATCH

## Not touched (not in the approval)
- studio-editor v4: identical to the branch (same version as the 12-11 deploy whose index.ts sha256 1cabcbcb… matched; branch file unchanged).
- campaign-media v3: **differs from the branch.** It bundles `campaign-proof/core.mjs`; v3 has a1609e3c…, the branch has a0eb6332… (changed in 5277eec, R59). Not deployed; needs its own approval.
- campaign-api and givemitz-mcp: approved but not deployed in this session (session capacity: ~186 KB and ~137 KB of source). Still v27 / v3. Next session: same method; a read-back over ~50 KB is saved to a file by the tool, so it can be hashed directly.

## Smoke / boot
Outbound HTTPS to `npzqmbtnmmdonupjpvlz.supabase.co` is blocked from this environment (proxy 403), so no HTTP request was sent. Logs (query_logs from 09:20Z): no entries; nothing invoked the new versions, so there is no boot log yet. Each deploy produced an eszip bundle (ezbr_sha256), so every relative import resolved at deploy time. Top-level code only reads env with fallbacks (`|| ''`, placeholder URL/key), so a missing secret does not throw at boot.

## Capabilities stay locked
No secret, env var or flag was set or changed; no cron, database, project setting or data change. Without their flags the new code refuses: commerce-api → 409 DISABLED (GIVEMITZ_R60_COMMERCE_ENABLED), platform-admin → 409 DISABLED (GIVEMITZ_R60_ADMIN_ENABLED), campaign-proof → 503 PROOF_NOT_CONFIGURED (GIVEMITZ_PRIVATE_PROOF_ENABLED + R2 keys) and 403 on retention without GIVEMITZ_PROOF_RETENTION_KEY, campaign-seo → 503 "Not configured" (GM_PUBLIC_ORIGIN), snapshot-publisher city wave off (GIVEMITZ_CITY_SNAPSHOTS_ENABLED≠1), grow-make-billing → 503 unless GIVEMITZ_GROW_MAKE_MODE=sandbox (as before). All of them also need an allowed browser origin (GIVEMITZ_ALLOWED_ORIGINS) for browser routes.

## HANDOFF
Staging Edge now: campaign-workspace v11, snapshot-publisher v17, grow-make-billing v6, campaign-proof v1, commerce-api v1, platform-admin v1, campaign-seo v1, studio-editor v4 (= branch). Behind the branch: campaign-api v27, givemitz-mcp v3 (approved, still to deploy), campaign-media v3 (needs approval). Next: deploy campaign-api and givemitz-mcp the same way; then one real request per function from a machine with HTTPS access to confirm boot.

## campaign-api (second session, 2026-12-13 ~09:52–09:58 UTC)
Same approval and method as above. Branch claude/integration HEAD 21aeba1. Only campaign-api was touched (givemitz-mcp was left to the parallel session).

- Version: v27 → **v28** (ezbr_sha256 7956142e…). verify_jwt=false (same as v27, confirmed from list_edge_functions before deploy), no import_map, entrypoint `campaign-api/index.ts` (folder layout, same as v27).
- Files: 13 (180,555 bytes) = `campaign-api/index.ts` + every file reachable through relative imports (transitive resolver, cross-checked with grep; `_shared/raffle-awards.mjs`/`raffle-sample.mjs` are not reachable from campaign-api).
- Read-back: get_edge_function output saved to a file and hashed by script against the branch. Result: ALL MATCH, no extra remote files.

### campaign-api
- campaign-api/index.ts `c962e6df0bcab400a340eabd6028e47c6710c976d6bd9066afa199674dc74674` MATCH
- _shared/final-ticket-wallet.mjs `e90866f1fa654812dd84284a674092cb1f55cdbd1d35b2b39ae4bc5576da080c` MATCH
- _shared/reward-shop.mjs `c78735e19aecc07ca2b17c07f7736b329168f6df9348037a7a19dc33b0d365d6` MATCH
- _shared/surprise-boxes.mjs `511ab3fe2a40c2a6f14af1bf59df2b8291b14a1d29183c5864ccc9112d48fb9f` MATCH
- _shared/campaign-generator.mjs `320d4812d8b9988b8c7cd29fbbec2fe9ec093134836b1413d064a7d2bb47429d` MATCH
- _shared/ops-routes.mjs `a6cac76cfd75f91edd07a8b972ddaee8a162ac3381c70398869d2ab612669773` MATCH
- _shared/mcp-drafts.mjs `98c4d745fd2050594de6d727741d4249b67fa8fbbb08219a1621ce9e3a685840` MATCH
- _shared/mission-rules.mjs `074ec6fbc8da17e139f2da43aa79afe7039a5278f07fb13934e85e7e663ac723` MATCH
- _shared/abuse-guard.mjs `6ba9a81938d249857f5e73d98eb0cc98277b1847dfde0c5606e238c3d8ef4d0e` MATCH
- _shared/public-missions.mjs `8c14d44b87958a3b61a8be31887ccf533d4b8a8b91fcca6581cc49d17dafac76` MATCH
- _shared/schools.mjs `e01c72ab507921268bf3ce2aad6e257fecb30752b330e380440e2e09e0661f22` MATCH
- _shared/city.mjs `f9addb81733833c6cd0b786c69291fe9874a98316f55bcd22db98897689eabf3` MATCH
- _shared/generator-ai.mjs `a1912bbf3acad2e8f53a1b3dbc41b66b8bdbbfc5f0634756ed791fa66b3b3f7a` MATCH
ALL MATCH

Smoke / boot: HTTPS to the project is still blocked from this environment, so no request was sent. query_logs from 09:50Z returned no entries (nothing invoked v28 yet); the deploy produced an eszip bundle, so every import resolved. Not confirmed: a live boot/request.
Capabilities stay locked: no secret, env var, flag, cron, DB or setting was changed. Flag-gated routes in this code (reward shop, raffle draws/daily claim, legacy upload/pending read, private proof, AI drafts, dynamic public reads) stay off without their flags; R56–R67 routes fail closed (MODULE_LOCKED) where their SQL is absent.
HANDOFF update: campaign-api now v28 (= branch). Still behind: givemitz-mcp v3 (parallel session), campaign-media v3 (needs approval).

## givemitz-mcp (third session, 2026-12-13 ~09:50–10:00 UTC)
Same approval and method as above. Branch claude/integration HEAD 21aeba1 at deploy (5ff832e only adds the campaign-api evidence). Only givemitz-mcp was touched.

- Pre-check: `npm run build:mcp-core` regenerated `_shared/generator-core.gen.mjs`; `git status` showed no diff, so the deployed core equals the committed one.
- Version: v3 → **v4** (deployed 09:57:57Z, ezbr_sha256 0aa8741b…). verify_jwt=false (same as v3, confirmed from list_edge_functions before deploy), no import_map.
- Layout: v3 was single-file (`index.ts`, `core.mjs`, `messages.mjs` at the root). v4 uses the folder layout with entrypoint `givemitz-mcp/index.ts`, because `tools.mjs` now imports `../_shared/generator-core.gen.mjs`.
- Files: 5 (137,361 bytes) = `givemitz-mcp/index.ts` + every file reachable through relative imports (transitive resolver, cross-checked with grep).
- Read-back: get_edge_function output saved to a file and hashed by script against the branch. Result: ALL MATCH, no extra remote files. This also closes the open note in d2_redeploy_2026-12-11.md (v3's automated sha256 re-check never ran): v3 is replaced, and v4 is verified by automated hash.

### givemitz-mcp
- givemitz-mcp/index.ts `4db0e7f5ad3416fe45b5b7744044a807615f9427f21ecd6ce2c6bfba3c0f5afa` MATCH
- givemitz-mcp/core.mjs `57c2bd2997edd769f02041e943131f30bc54a94b9c98fbafa5def70a02315364` MATCH
- givemitz-mcp/messages.mjs `c811bbfa499a56b718e29a00aeedf141899d59e481179ad0eef377c43d01ac87` MATCH
- givemitz-mcp/tools.mjs `d0d0912ff16c47ae32244f19ee843e2dea51f460a39c1f96f4bb0d3c637fa5ba` MATCH
- _shared/generator-core.gen.mjs `dcd9835ec62d7211aee1b670a7d43c77d9ccf86ff000d056cb4ffeedd9226236` MATCH
ALL MATCH

Smoke / boot: HTTPS to the project is still blocked from this environment, so no request was sent. query_logs from 09:50Z returned no entries for this function (nothing invoked v4 yet). The deploy produced an eszip bundle, so every import resolved. Not confirmed: a live boot or request.
Capabilities stay locked: no secret, env var, flag, cron, DB or setting was changed. The first line of the handler returns 503 "MCP not configured" unless GIVEMITZ_MCP_ENABLED === 'true' (and GIVEMITZ_MCP_RESOURCE is valid and GIVEMITZ_MCP_CLIENT_IDS is a non-empty list of UUIDs), so every call is refused while the flag stays unset. Top-level code only reads env with `|| ''` fallbacks, so missing secrets do not throw at boot.
HANDOFF update: givemitz-mcp now v4 (= branch). All 9 approved functions are now on staging and equal to the branch. Still behind: campaign-media v3 (needs its own approval). Next: one real request per function from a machine with HTTPS access to confirm boot.
