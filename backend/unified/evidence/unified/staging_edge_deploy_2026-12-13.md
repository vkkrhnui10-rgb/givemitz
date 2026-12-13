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
