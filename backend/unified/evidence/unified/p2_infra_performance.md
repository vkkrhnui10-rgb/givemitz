# P2 infra · package 4: performance — evidence

## Bundle (vite build, demo mode; `node scripts/bundle-report.mjs`; gzip -9)
| | d09c352 (before the 5 merges) | after the merges (measured at 882f1d3 = 7949733 + the R62 client code) | now |
|---|---|---|---|
| entry chunk | 307,578 B (98,305 gz) | 347,022 B (110,828 gz) | 297,233 B (93,539 gz) |
| first load (entry + its static imports) | 319,037 B (102,782 gz), 2 files | 359,108 B (115,997 gz), 6 files | 309,319 B (98,708 gz), 6 files |
| dashboard route (beyond first load) | 116,063 gz | 152,063 gz | 68,639 gz |
| campaign route | 39,010 gz | 48,272 gz | 51,318 gz |

What moved: the demo studio (with the vendored studio model `pro-model.mjs`, 20 KB), the demo boxes store and the demo generator now load on first use (`src/api/lazyApi.ts`: async stand-ins, the same API); the dashboard's People / Features / Settings / Studio / Insights tabs are lazy (Overview and Tasks stay). Preload stays limited to the critical routes (home, campaign, group: existing route-preload). Images: the existing WebP pipeline (`scripts/optimize-images.py`, prefer-webp plugin) is unchanged. The campaign route grew with phase-2 participant features (boxes panel, participant kit): not split further (they show on that page).

Supabase calls: no polling of the API anywhere (grep: only clocks and the demo store poll); public pages read the CDN snapshot (unchanged). Reads now retry at most twice on a 5xx/network error (package 3), which can add at most 2 calls to a failing read.

## Main screens with R56–R60 + R62 on the W5 load fixture (`tools/p2_infra/screens_p2.sh`)
Local PG16, campaign i=7; avg of 30 warm calls; buffers = one call after 8 warm calls (generic plans, as a pooled connection).

Before the R62 plan setting (first run):
```
== 50 campaigns: campaigns=50 profiles=6000 submissions=24000 ledger=24000
  snapshot_v2                avg_ms=4.375    buffers=496
  owner_record               avg_ms=0.541    buffers=7
  queue_pending              avg_ms=1.282    buffers=63
  participants               avg_ms=1.632    buffers=318
  group_totals_overview      avg_ms=3.533    buffers=543
  participant_progress       avg_ms=0.776    buffers=33
  list_campaigns             avg_ms=1.347    buffers=19
  team_dashboard             avg_ms=1.051    buffers=406
  r58_analytics              avg_ms=19.133   buffers=14150
  r58_participants           avg_ms=8.490    buffers=890
  r56_box_list               avg_ms=0.746    buffers=15
  r59_participant_missions   avg_ms=0.458    buffers=10
  r62_rate_take              avg_ms=0.435    buffers=6
== 100 campaigns: campaigns=100 profiles=12000 submissions=48000 ledger=48000
  snapshot_v2                avg_ms=4.422    buffers=500
  owner_record               avg_ms=0.404    buffers=7
  queue_pending              avg_ms=1.373    buffers=66
  participants               avg_ms=1.175    buffers=369
  group_totals_overview      avg_ms=2.808    buffers=545
  participant_progress       avg_ms=0.651    buffers=39
  list_campaigns             avg_ms=0.871    buffers=22
  team_dashboard             avg_ms=1.339    buffers=408
  r58_analytics              avg_ms=17.474   buffers=26375
  r58_participants           avg_ms=8.812    buffers=892
  r56_box_list               avg_ms=0.639    buffers=16
  r59_participant_missions   avg_ms=0.505    buffers=10
  r62_rate_take              avg_ms=0.271    buffers=6
```
With R62 (gm_r58_analytics: plan_cache_mode=force_custom_plan):
```
== 50 campaigns: campaigns=50 profiles=6000 submissions=24000 ledger=24000
  snapshot_v2                avg_ms=5.003    buffers=496
  owner_record               avg_ms=0.669    buffers=7
  queue_pending              avg_ms=1.741    buffers=63
  participants               avg_ms=1.767    buffers=319
  group_totals_overview      avg_ms=3.564    buffers=543
  participant_progress       avg_ms=0.960    buffers=33
  list_campaigns             avg_ms=1.163    buffers=19
  team_dashboard             avg_ms=1.806    buffers=406
  r58_analytics              avg_ms=12.880   buffers=1606
  r58_participants           avg_ms=6.279    buffers=890
  r56_box_list               avg_ms=0.849    buffers=15
  r59_participant_missions   avg_ms=0.463    buffers=10
  r62_rate_take              avg_ms=0.346    buffers=6
== 100 campaigns: campaigns=100 profiles=12000 submissions=48000 ledger=48000
  snapshot_v2                avg_ms=4.732    buffers=505
  owner_record               avg_ms=0.553    buffers=7
  queue_pending              avg_ms=1.484    buffers=66
  participants               avg_ms=1.677    buffers=370
  group_totals_overview      avg_ms=2.818    buffers=553
  participant_progress       avg_ms=0.607    buffers=39
  list_campaigns             avg_ms=1.218    buffers=22
  team_dashboard             avg_ms=1.212    buffers=408
  r58_analytics              avg_ms=14.162   buffers=1832
  r58_participants           avg_ms=8.467    buffers=892
  r56_box_list               avg_ms=0.718    buffers=16
  r59_participant_missions   avg_ms=0.436    buffers=10
  r62_rate_take              avg_ms=0.363    buffers=6
```
Finding: `gm_r58_analytics` (R58, dashboard data tab) under a generic plan started its impact-units query from a seq scan of ALL participant_profiles of the platform and probed impact_ledger per profile (auto_explain: Nested Loop, 12,000 loops, 24,120 buffers): 14,150 → 26,375 buffers when the platform doubled. R62 sets custom plans for that function only (ALTER, body untouched): 1,606 → 1,832. The remaining growth (+14%) is the planner's hash join over the profiles' table (149 pages at 12k profiles), which it replaces with index probes as the table grows (cost-based). All other screens are flat (±0–17%, same as W5). No new index needed. gm_r62_rate_take: 0.27–0.43 ms, 6 buffers.

Not done: Lighthouse mobile in a real browser (none here).
