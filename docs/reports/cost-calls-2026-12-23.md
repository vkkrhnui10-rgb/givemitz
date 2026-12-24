# פלט המדידה למודל העלות (23.12.2026)

הפקודה: `NO_PROXY='*' NODE_EXTRA_CA_CERTS=/tmp/gm-stack/ca.pem GM_COST_PSQL=1 node scripts/cost/journey-calls.mjs 80 3 8 5`, מול המערכת המקומית (scripts/stack). ההסבר: [COST_MODEL_HE.md](../COST_MODEL_HE.md).

הערה: הבתים הם גוף התשובה בלבד, בלי כותרות HTTP ובלי דחיסה. pg_stat_statements נמדד על מסד משותף, ובאותו זמן סוכן אחר הריץ עומס על payment_orders, ולכן רק השורות של הפונקציות שלנו (gm_submit_batch, gm_approve_batch וכו') רלוונטיות.

## מדידה: 2026-12-23T21:31:35.624Z עד 2026-12-23T21:33:49.726Z
משתתפים 80, דיווחים לכל משתתף 3, שחקנים בחידון 8, שאלות 5. קמפיין g-1e81a7bf60244f1ead6e4c97ee45cb3b.

## manager (6 קריאות)
| קריאה | פעמים | בתים נשלחו (ממוצע) | בתים חזרו (ממוצע) | מ"ש (ממוצע) | קריאות פנימיות למסד (ממוצע) | 4xx/5xx |
|---|---|---|---|---|---|---|
| auth-signup | 1 | 87 | 1166 | 179 | 0.0 | 0 |
| create-campaign | 1 | 413 | 88 | 102 | 2.0 | 0 |
| get-admin-campaign | 2 | 84 | 1501 | 22 | 2.0 | 0 |
| activate-free | 1 | 79 | 281 | 17 | 2.0 | 0 |
| admin-mission-catalog | 1 | 87 | 653 | 19 | 2.0 | 0 |

## viewer (160 קריאות)
| קריאה | פעמים | בתים נשלחו (ממוצע) | בתים חזרו (ממוצע) | מ"ש (ממוצע) | קריאות פנימיות למסד (ממוצע) | 4xx/5xx |
|---|---|---|---|---|---|---|
| snapshot-v2 GET | 80 | 0 | 1986 | 2 | 0.6 | 0 |
| public-live-teasers | 80 | 85 | 2 | 10 | 1.6 | 0 |

## participant (321 קריאות)
| קריאה | פעמים | בתים נשלחו (ממוצע) | בתים חזרו (ממוצע) | מ"ש (ממוצע) | קריאות פנימיות למסד (ממוצע) | 4xx/5xx |
|---|---|---|---|---|---|---|
| enroll-participant | 80 | 340 | 319 | 20 | 2.5 | 0 |
| submit-report-batch | 240 | 430 | 149 | 15 | 2.4 | 0 |
| recover-profile | 1 | 200 | 330 | 18 | 2.0 | 0 |

## participant-visit (320 קריאות)
| קריאה | פעמים | בתים נשלחו (ממוצע) | בתים חזרו (ממוצע) | מ"ש (ממוצע) | קריאות פנימיות למסד (ממוצע) | 4xx/5xx |
|---|---|---|---|---|---|---|
| snapshot-v2 GET | 80 | 0 | 1986 | 3 | 0.6 | 0 |
| public-live-teasers | 80 | 85 | 2 | 10 | 1.6 | 0 |
| participant-missions | 80 | 215 | 75 | 8 | 1.7 | 0 |
| participant-progress | 80 | 215 | 104 | 7 | 1.8 | 0 |

## personal-area (160 קריאות)
| קריאה | פעמים | בתים נשלחו (ממוצע) | בתים חזרו (ממוצע) | מ"ש (ממוצע) | קריאות פנימיות למסד (ממוצע) | 4xx/5xx |
|---|---|---|---|---|---|---|
| participant-achievements | 80 | 219 | 186 | 12 | 1.7 | 0 |
| participant-private-rank | 80 | 219 | 58 | 9 | 1.2 | 0 |

## manager-approve (13 קריאות)
| קריאה | פעמים | בתים נשלחו (ממוצע) | בתים חזרו (ממוצע) | מ"ש (ממוצע) | קריאות פנימיות למסד (ממוצע) | 4xx/5xx |
|---|---|---|---|---|---|---|
| admin-submission-queue | 1 | 103 | 12547 | 14 | 3.0 | 0 |
| approve-submissions-batch | 12 | 837 | 1553 | 68 | 2.0 | 0 |

## quiz-host (98 קריאות)
| קריאה | פעמים | בתים נשלחו (ממוצע) | בתים חזרו (ממוצע) | מ"ש (ממוצע) | קריאות פנימיות למסד (ממוצע) | 4xx/5xx |
|---|---|---|---|---|---|---|
| admin-live-save | 1 | 1726 | 1817 | 61 | 2.0 | 0 |
| admin-live-start | 1 | 148 | 64 | 60 | 6.0 | 0 |
| admin-live-host | 48 | 129 | 4621 | 17 | 2.0 | 0 |
| admin-live-act | 48 | 211 | 4050 | 26 | 3.5 | 0 |

## quiz-screen (6 קריאות)
| קריאה | פעמים | בתים נשלחו (ממוצע) | בתים חזרו (ממוצע) | מ"ש (ממוצע) | קריאות פנימיות למסד (ממוצע) | 4xx/5xx |
|---|---|---|---|---|---|---|
| public-live-screen | 6 | 47 | 1622 | 9 | 1.5 | 0 |

## quiz-player (96 קריאות)
| קריאה | פעמים | בתים נשלחו (ממוצע) | בתים חזרו (ממוצע) | מ"ש (ממוצע) | קריאות פנימיות למסד (ממוצע) | 4xx/5xx |
|---|---|---|---|---|---|---|
| public-live-lookup | 8 | 47 | 203 | 8 | 1.6 | 0 |
| participant-live-join | 8 | 341 | 1474 | 8 | 1.8 | 0 |
| participant-live-answer | 40 | 346 | 17 | 12 | 1.6 | 0 |
| participant-live-state | 40 | 323 | 984 | 9 | 1.6 | 0 |

## סכומים
- קריאות לפונקציות (Edge) שלי: 1019. ביומן השער בחלון הריצה: 1019 (כולל סוכנים אחרים שרצו במקביל, אם היו).
- קריאות לקובץ הציבורי (Storage): 160, גודל הקובץ: בהתחלה 1986 בתים, אחרי 240 דיווחים מאושרים 2037 בתים.
- הזמן מהאישור האחרון עד שהנקודות הופיעו בקובץ הציבורי: 80.5 שניות.
- חידון: הגיע לסיום.
- תשובות 4xx/5xx: אין.
- פרסומים של הקובץ הציבורי לקמפיין הזה בזמן הריצה (132 שניות): 2 ערכים שונים של published_at (כל אחד = 2 העלאות JSON ל-Storage, ועוד קובץ הגדרות כשהן משתנות).

## שורות הקמפיין במסד (בלי אינדקסים)
| טבלה | שורות | בתים |
|---|---|---|
| submissions | 240 | 113280 |
| impact_ledger | 240 | 36480 |
| audit_events | 246 | 35688 |
| score_ledger | 240 | 34560 |
| reward_ledger | 240 | 28797 |
| participant_profiles | 80 | 8317 |
| participations | 80 | 6397 |
| gm_r72_runs | 1 | 1794 |
| gm_score_adjustments | 8 | 1536 |
| gm_r72_quizzes | 1 | 848 |
| missions | 1 | 235 |
| campaign_groups | 3 | 227 |
| gm_campaign_creation_requests | 1 | 152 |
| gm_public_snapshot_jobs | 1 | 144 |
| campaign_runs | 1 | 140 |
| **סך הכול** | 1383 | 268595 |

## pg_stat_statements בחלון הריצה (מסד משותף: כולל גם עבודה של סוכנים אחרים ושל השעון)
סך הכול: 987622 הרצות, 25914 מ"ש.
| הרצות | מ"ש סה"כ | שאילתה |
|---|---|---|
| 459667 | 14702.3 | `payment_orders :: SELECT * FROM public.payment_orders WHERE id=p_order AND grow_request_id IS NOT NUL` |
| 461776 | 4568.1 | ` :: select set_config('search_path', $1, true), set_config('role', $2, true), set_config('requ` |
| 94 | 923.2 | `gm_claim_public_snapshots :: WITH pgrst_source AS (SELECT "pgrst_call".* FROM (SELECT $1 AS json_data) pgrst_payload, L` |
| 94 | 789.4 | `gm_public_snapshot_jobs :: with picked as ( select j.campaign_id from public.gm_public_snapshot_jobs j jo` |
| 12 | 521.2 | `gm_approve_batch :: WITH pgrst_source AS (SELECT pgrst_call.pgrst_scalar FROM (SELECT $1 AS json_data) pgrst_p` |
| 13416 | 459.8 | `gm_r17_final_window :: SELECT CASE -- Never defeat backoff or leases. Explicit invalidation keeps its earlier d` |
| 62 | 353.3 | `gm_public_snapshot_payload_v2 :: WITH pgrst_source AS (SELECT pgrst_call.pgrst_scalar FROM (SELECT $1 AS json_data) pgrst_p` |
| 240 | 342.2 | `gm_submit_batch :: WITH pgrst_source AS (SELECT pgrst_call.pgrst_scalar FROM (SELECT $1 AS json_data) pgrst_p` |
| 97 | 167.8 | `gm_r72_host_load :: WITH pgrst_source AS (SELECT pgrst_call.pgrst_scalar FROM (SELECT $1 AS json_data) pgrst_p` |
| 62 | 167.7 | `gm_public_snapshot_payload :: WITH pgrst_source AS (SELECT pgrst_call.pgrst_scalar FROM (SELECT $1 AS json_data) pgrst_p` |
| 240 | 157.6 | `submissions :: insert into public.submissions(campaign_id,run_id,mission_id,profile_id,client_request_id,` |
| 80 | 140.3 | `gm_participant_achievements :: WITH pgrst_source AS (SELECT pgrst_call.pgrst_scalar FROM (SELECT $1 AS json_data) pgrst_p` |

