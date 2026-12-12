# GiveMitz: מפת יכולות (שלב 2, 11.12.2026)

ענף `claude/integration` @ `4d5541d`. כל הראיות בתיקייה `backend/unified/evidence/unified/` (בטבלאות: שם הקובץ בלבד). בקשות העובדים: `requests/p2-*.md`.

## מקרא סטטוס (בעמודה "יכולת", בסוגריים)
| תג | פירוש |
|---|---|
| **בנוי** | הקוד בענף: שרת (candidate או Edge), API (demo + live) וממשק. |
| **נבדק** | בדיקות אוטומטיות עוברות ויש קובץ ראיה: vitest (jsdom), node, pg17 על PG16 מקומי חד-פעמי. **לא בדפדפן אמיתי ולא בטלפון**: בסביבה הזאת אין דפדפן ואין HTTP ל-`*.supabase.co`, ולכן לאף יכולת עם ממשק אין PASS קצה לקצה. |
| **להפעלה** | הקוד מוכן ומחכה לבעלים: החלת candidate ב-staging, פריסת Edge, טוקן ב-`VITE_GM_ACCEPTED`, סוד או הגדרה בדשבורד. אין בזה באג. |
| **חסר** | לא פותח (או פותח חלקית). מה שחסר כתוב בעמודה "מה נשאר". |

מצב staging: מוחלים עד R55 (75 מיגרציות). **R56–R67 לא הוחלו** (R64 לא קיים). אף פונקציית Edge של שלב 2 לא נפרסה. לכן כל שורה עם שרת R56+ היא לכל היותר "נבדק · להפעלה".
בכל שורה עם ממשק, "מה נשאר" כולל גם בדיקה בדפדפן ובטלפון (360–414 px) ובדסקטופ, גם אם לא נכתב שוב.

## 1. גיימיפיקציה ותיבות הפתעה
| יכולת | קוד | שרת (candidate) | ממשק | אינטגרציה | בדיקות | חסמים | מה נשאר | ראיה | קומיט |
|---|---|---|---|---|---|---|---|---|---|
| הגדרת תיבות: 8 עיצובים, פרסים, טריגר, מלאי, קודים (נבדק · להפעלה) | `src/features/boxes/*`, `src/api/{boxes,demoBoxes}.ts`, `live/boxes.ts` | R56 `gm_r56_box_save/_codes_add/_list` | BoxesManager (תצוגה + ניסיון פתיחה) | campaign-api `admin-box*` | pg17 R56 §2-4, node r56-boxes, vitest boxes | R56, פריסת campaign-api, טוקן `surprise-boxes` | — | p2_boxes_surprise_boxes.md | f675f78, 75aef48 |
| זכאות אוטומטית (דרגה, נקודות, דיווחים, משימה, רצף, יעד אישי/קבוצתי/קמפיין) (נבדק · להפעלה) | טריגר `gm_r56_after_score`, `gm_r56_evaluate` (savepoint לכל תיבה) | R56 | התקדמות לתיבה הבאה, רצף | שרת בלבד | pg17 R56 §4-5, race `R56_RACE_PASS` | כמו מעלה | רצף מחושב לכל אישור (למשתתף בלבד) | p2_boxes_surprise_boxes.md, p2_fixes_round3.md | f675f78, 0e1d6e9 |
| כלל אחד לנקודות נגזרות (תיבה/אוטומציה לא מפעילות תיבה/אוטומציה) (נבדק · להפעלה) | `gm_r56_trigger_points`, `gm_r56_derived_requests` | R56 + R58 | — | תיבות + אוטומציות | repro `P2_REVIEW_R1_CLEAN`, p2-fixes | R56, R58 | אישור בעלים (החלטה 5) | p2_fixes_round3.md | 0e1d6e9 |
| יעדי קבוצה/קמפיין בלי סכימה חוזרת + חלוקה לכולם (נבדק · להפעלה) | `gm_r56_run_totals`, `goal_reached`, `goal_fanout` | R56, נקרא מ-`gm_r58_tick` | — | tick / "הפעלה עכשיו" | repro -07, `R56_GOAL_RACE_PASS` ×4, perf 4.38→2.11 ms | R56, R58, מתזמן | בלי מתזמן: מקבלים באישור הבא | p2_fixes_round3.md | 0e1d6e9 |
| פתיחה אטומית ואידמפוטנטית (נבדק · להפעלה) | `gm_r56_open_box`, `BoxOpener.tsx` | R56 | פותחן במסך מלא | `participant-box-open` | pg17 §7, race, vitest | R56, טוקן | — | p2_boxes_surprise_boxes.md | 75aef48 |
| אנימציית פתיחה ברמה בינלאומית (8 עיצובים, שלבים, דרגות, חלקיקים, רטט, צליל כבוי כברירת מחדל) (נבדק) | `features/boxes/{stage,geo,designs,fx,reveal,sound,haptics}.ts` | אין (מציג תוצאת R56) | פותחן, מדף, תצוגת בעלים | chunks עצלים (פותחן 28.19 KB gz) | vitest boxes + boxes-motion (20), smoke של מרנדר | — | fps בטלפון אמיתי, האזנה במכשיר | p2_boxes2.md, `p2_boxes2/*.mp4`, p2_glue_round2.md §1, p2_glue_box_phases.png | ef2b97b, c86edca |
| הענקה ידנית + מסירת פרס פיזי (בעלים וצוות) (נבדק · להפעלה) | `gm_r56_box_grant`, `gm_r56_box_redeem`, `glue/StaffBoxes.tsx` | R56 (+R58 participants) | מנהל "הענקה", "פרסים למסירה", מסך צוות | `admin-box-grant/-redeem` | pg17 §8-9, node, vitest glue | R56, טוקנים `surprise-boxes`, `ops-analytics` | — | p2_boxes_surprise_boxes.md, p2_glue_round2.md | 75aef48, 4fa8a52 |
| משימת בונוס נסתרת: נפתחת רק בפתיחת התיבה, ניתנת לדיווח (נבדק · להפעלה) | hidden_missions, `public-missions.mjs`, `glue/participantBoxes.tsx`, `demoHiddenTasks.ts` | R56 | teaser בדף, גיליון דיווח, אזור אישי | `gm_submit`, public-get מסנן | pg17 R56, repro -03/-06, vitest glue, p2-fixes | R56, פריסת campaign-api | — | p2_fixes_round3.md, p2_glue_round2.md | 0e1d6e9, 4fa8a52 |
| מספרי תיבות בנתונים ובדוח סיום (נבדק · להפעלה) | `glue/boxStats*` | R61 `gm_r58_analytics_ext` | נתונים, דוח סיום | ops-analytics | pg17 R61, node r61-glue, vitest | R61, טוקן `ops-analytics` | — | p2_glue_round2.md | 4fa8a52 |
| חנות פרסים למשתתף (ארנק, גלריה, אישור, הזמנות שלי, פרסים ממתינים) (נבדק · להפעלה) | `src/features/shop/*` | R30/R31 (מוחל) | ShopEntry, ShopSheet, משבצת באזור האישי | live + demo | shop-participant (12) | דגל `GIVEMITZ_R30_REWARD_SHOP_ENABLED`, טוקן `reward-shop` | — | p2_shop.md | 421d122, 47fa2a7, 3ead5b3 |
| חנות פרסים לבעלים: קטלוג, מסירות, היסטוריה, CSV, תצוגה (נבדק · להפעלה) | `dashboard/parts/RewardShop.tsx` | R30/R31 | חלון עם לשוניות | campaign-workspace `shop-*` | shop-owner (7), reward-shop-owner (10) | כמו מעלה | — | p2_shop.md | 421d122 |
| קטגוריות פרסים (רשימה סגורה) (נבדק · להפעלה) | `_shared/reward-shop.mjs`, `shopCategories.ts` | R65 | בחירה + סינון | flag `categories` בקטלוג | pg17 R65, node r65 (4) | R65, פריסה מחדש של campaign-workspace ו-campaign-api | העתקת קטגוריות בשכפול (לא נבנה) | p2_shop.md | f24716f |
| תמונות פרסים (נבדק · להפעלה) | `uploadImage` → campaign-media | R31 | העלאה בטופס | טוקן `public-media` | shop-owner | R2 + `public-media` | בדיקת R2 חיה | p2_shop.md | 421d122 |
| הגרלות, גלגל, פרס אקראי, נקודות לקבוצה בלבד (נעול) | CHECK `pick_mode='all'`, P2302 | R56 + קודמים | מוצג נעול | — | pg17 R56 §2, s41 staging | החלטה משפטית/מנוע | נשאר נעול | p2_boxes_surprise_boxes.md | f675f78 |

## 2. מחולל, ספרייה ושכפול
| יכולת | קוד | שרת (candidate) | ממשק | אינטגרציה | בדיקות | חסמים | מה נשאר | ראיה | קומיט |
|---|---|---|---|---|---|---|---|---|---|
| מחולל חכם מטקסט חופשי (חוקים, בלי AI, בלי עלות) (נבדק) | `src/features/generator/*` | אין (שמירה דרך `campaigns.create` הקיים) | `#/new` | API קיים | parser 54, schema 16, ui 5 | — | — | p2_generator_templates_duplication.md | c00e57a, efeb1bd |
| תוכנית קמפיין (תיבות, חבילת הודעות, פלייר, תעודה, תוכנית יומית, שעות כפל) (נבדק · להפעלה) | `api/generator.ts`, `live/generator.ts`, `demoGenerator.ts` | R57 `gm_r57_plan` (שעות כפל דרך R33) | נשמר עם הטיוטה, `#/pack/:id` | `plan-read/plan-save` | pg17 R57, node r57-generator, vitest | R57, טוקן `generator` | — | p2_generator_templates_duplication.md | ac30b40, c00e57a |
| תיבות מהמחולל → תיבות אמיתיות (נבדק · להפעלה) | `glue/planBoxes.ts` | R56 | שלב "תיבות" בתוצאה | `box-save` | vitest glue | R56 | — | p2_glue_round2.md | 4fa8a52 |
| הצעות אוטומציה בלחיצה (נבדק · להפעלה) | `glue/automationSuggestions.tsx`, `automationRules.ts` | R58 rules | תצוגה מקדימה במחולל | `ops-rule` | vitest glue | טוקן `ops-automations` | בדף הספרייה מוצג רק אחרי "פתח במחולל" | p2_glue_round2.md | 4fa8a52 |
| ספריית קמפיינים מוכנה (19: 15 + למידה מרחוק + 3 עירוניות) (נבדק) | `features/generator/library.ts` | אין | `#/new` › ספריית קמפיינים | אותו מנוע | schema (כל התבניות תקינות) | — | בדיקת נוסח ע"י הבעלים | p2_generator_templates_duplication.md, p2_schools.md, p2_city.md | c00e57a |
| תבניות של הבעלים (50 לבעלים) (נבדק · להפעלה) | `generator.ts` | R57 `gm_r57_template_*` | התבניות שלי | `template-*` | pg17 R57, vitest | R57, טוקן | תבניות משותפות לארגון | p2_generator_templates_duplication.md | ac30b40 |
| שכפול מתקדם (תיבות, אוטומציות מושהות, חוקי משימות, נסתרות נשארות נסתרות, אטומי, מבוקר) (נבדק · להפעלה) | `DuplicatePage.tsx` | R57 `gm_r57_duplicate_*` | `#/duplicate/:id` | `duplicate-*` | pg17 R57, repro -04, vitest | R57 (דורש R56), טוקן | העתקת צוות (נדחה); demo לא מעתיק תיבות אמיתיות | p2_fixes_round3.md | ac30b40, 0e1d6e9 |
| חבילת הודעות ותעודות (נבדק) | `PackPage.tsx`, `messages.ts` | קורא R57 (או הגדרות הקמפיין, מסומן) | `#/pack/:id` | — | ui test | — | — | p2_generator_templates_duplication.md | c00e57a |
| מתאם טיוטת AI + מכסה יומית (בנוי, כבוי) | `_shared/generator-ai.mjs`, `gm_r57_ai_draft_take` | R57 + דגלי Edge | תיבת סימון רק כשהשרת מדווח `ai:true` | `generator-ai-draft` | node (כבוי, ולידציה, בלי דליפת מפתח), repro -13 | החלטת בעלים: ספק, עלות | prompt/schema לספק אמיתי | p2_generator_templates_duplication.md, p2_fixes_round3.md | 70d4a91, 0e1d6e9 |

## 3. סטודיו (בבעלות ענף נפרד `claude/ws-studio`; כאן רק מה שעל `claude/integration`)
| יכולת | קוד | שרת (candidate) | ממשק | אינטגרציה | בדיקות | חסמים | מה נשאר | ראיה | קומיט |
|---|---|---|---|---|---|---|---|---|---|
| עורך פלייר ושמירה (נבדק, שרת ב-staging) | `pages/dashboard/studio/{StudioTab,FlyerEditor,DocCard,Thumb}.tsx` | R4/S47 (מוחל), studio-editor v4 (פרוס) | לשונית סטודיו | studio-editor | e2e staging בתוך ROLLBACK, vitest studio | — | בדפדפן | FINAL_ACCEPTANCE.md §1.2, §7.4 | (שלב 1) |
| היסטוריית גרסאות (נבדק · להפעלה) | `HistorySheet.tsx` | R28 + R53 (מוחלים) | "גרסאות קודמות" | studio-editor | studio-history.test.tsx, r53 staging | דגל `GIVEMITZ_R28_STUDIO_HISTORY_ENABLED`, טוקן `studio-history` | — | staging_r53_r55_2026-12-11.md | a83a6a7 |
| ייצוא והורדה (בנוי, בלי ראיה) | `ExportSheet.tsx` | צד לקוח | גיליון ייצוא | — | אין (ב-jsdom אין canvas) | — | בדיקה בדפדפן | FINAL_ACCEPTANCE.md #13c | (שלב 1) |
| סטודיו הודעות (בנוי) | `MessageStudio.tsx` | קיים | לשונית | — | vitest קיים | — | — | FINAL_ACCEPTANCE.md | (שלב 1) |
| demo של הסטודיו נטען רק בשימוש (נבדק) | `src/api/lazyApi.ts` | — | — | demo | vitest מלא | — | — | p2_infra_performance.md | d32b18f |
| תקציר פלייר מהמחולל + `textToDesign` (חסר) | `generator/textToDesign.ts`, `plan.flyers` ב-R57 | R57 | לא מחובר לסטודיו | — | schema test | ענף הסטודיו | חיבור בסטודיו (ws-studio) | p2-generator.md | c00e57a |
| מעצב AI, עיצובים שמורים כתמונות, העתקת עיצוב (לא על integration) | ענף `claude/ws-studio` | — | — | — | בענף ההוא | מיזוג ע"י המאחד | לא מוזג | ענף ws-studio | 3406308, a2d1e36 |

## 4. ניהול קמפיין, אוטומציות, נתונים, ארגון ועיר
| יכולת | קוד | שרת (candidate) | ממשק | אינטגרציה | בדיקות | חסמים | מה נשאר | ראיה | קומיט |
|---|---|---|---|---|---|---|---|---|---|
| נתונים אמיתיים מאגרגטים בשרת (ימים/שעות ירושלים, קבוצות, משימות, השתתפות, לא פעילים, שימור, יעד, מגמת דירוג, חנות) (נבדק · להפעלה) | `api/ops.ts`, `live/ops.ts`, `features/ops/AnalyticsView.tsx`, `charts.tsx` | R58 `gm_r58_analytics`, `gm_r58_participants` (+R62 custom plan) | נתונים ואוטומציות › נתונים | `ops-analytics`, `ops-participants` | pg17 R58, EXPLAIN 10/50/100, node, vitest | R58, טוקן `ops-analytics` | תצוגת נתונים במסך המדריך (StaffPage) | p2_ops_analytics_automations.md, p2_ops/r58_explain_10_50_100.txt, p2_infra_performance.md | f285f65, d706256 |
| ייצוא CSV (BOM, מרכאות, הגנת נוסחאות) (נבדק) | `features/ops/exports.ts` | אגרגטים | כפתורים | — | vitest | — | — | p2_ops_analytics_automations.md | d706256 |
| דוח סיום להדפסה (בנוי) | `ReportView.tsx` | אגרגטים | דוח סיום | — | tsc בלבד | — | תצוגת הדפסה בדפדפן | p2_ops_analytics_automations.md | d706256 |
| המלצות לפי חוקים (בלי AI) (נבדק) | `recommend.ts` | — | נתונים | — | vitest | — | — | p2_ops_analytics_automations.md | d706256 |
| מרכז אוטומציות: 12 טריגרים × 10 פעולות, ציר זמן, לוח חודשי, טיוטות, "הפעלה עכשיו" (נבדק · להפעלה) | `AutomationsView.tsx`, `labels.ts` | R58 rules/queue/tick/runs/drafts | אוטומציות | `ops-automations/rule/rule-fire/run-due/draft-dismiss` | pg17 R58, `R58_CONCURRENT_TICKS_PASS`, node, vitest | R58, טוקן `ops-automations`, מתזמן | — | p2_ops_analytics_automations.md | f285f65, d706256 |
| אוטומציה נותנת תיבה (נבדק · להפעלה) | `gm_r58_act` → `gm_r56_box_grant` | R58 + R56 | בוחר תיבה | `ops-rule` | pg17 R61 §1, repro -01 | R56, R58 | — | p2_glue_round2.md | 4fa8a52 |
| שעות כפל מתוזמנות (נבדק · להפעלה) | פעולה `double_hour` | דרך `gm_r49_double_hour` | עורך | — | pg17 R58 (בלי ×4 עם R54) | R58 | — | p2_ops_analytics_automations.md | f285f65 |
| תקלות פלטפורמה למפעיל (חסר ממשק) | — | `gm_r58_platform_failures` | אין | `ops-platform-failures` (aal2) | pg17, node | — | פאנל במסך הבקרה | p2_ops_analytics_automations.md | 59d1ec2 |
| תצוגת ארגון + תחרות בין סניפים + יעד משותף + CSV מאוחד (נבדק · להפעלה) | `OrgView.tsx` | `gm_r58_org_overview`, `gm_r58_org_goal` | הארגון | `ops-org`, `ops-org-goal` | pg17, vitest | טוקן `ops-org` | — | p2_ops_analytics_automations.md | d706256 |
| העברת בעלות דו-שלבית (חסומה בתשלום ממתין/שולם ולא הופעל/חריגה פתוחה; צוות מושהה; קבלות לבעלים הקודם) (נבדק · להפעלה) | `TransferCard`, `TransferAcceptPage.tsx` | `gm_r58_transfer` | הארגון, `#/transfer/<token>` | `ops-transfer` | pg17, repro -12, node + vitest | טוקן `ops-org` | — | p2_fixes_round3.md | d706256, 0e1d6e9 |
| מבצע עירוני: יצירה, הזמנת יחידות בקוד (hash בלבד), הסכמה מפורשת, אגרגטים מבודדים לכל יחידה, נרמול הוגן (נבדק · להפעלה) | `src/features/city/*`, `api/{city,demoCity}.ts`, `live/city.ts` | R67 `gm_r67_city_admin/_unit/_board` | `#/city`, `#/city/<id>`, `#/city-join`, דשבורד › מבצע עירוני | campaign-api `city-*` | pg17 R67, EXPLAIN 150 יחידות, node r67-city, vitest + axe | R67, טוקן `city` | נוסח ההסכמה (החלטה 24) | p2_city.md, p2_city_explain_150.txt | e09239f, d0ef90b |
| לוח עירוני ציבורי + מסך טלוויזיה + תג עירוני בדף הקמפיין (נבדק · להפעלה) | `CityPublicPage`, `CityScreenPage`, `CityBadge` | R67 + snapshot-publisher (גל עירוני) | `#/cv/<slug>`, `#/cv/<slug>/tv` | CDN | node publisher, vitest + axe | פריסת snapshot-publisher + `GIVEMITZ_CITY_SNAPSHOTS_ENABLED=1` | הסרה יזומה של לוח שהסתיים; תג = GET אחד לכל צפייה | p2_city.md | e09239f, d0ef90b |

## 5. משתתף, הוכחה בתמונה, PWA ובתי ספר
| יכולת | קוד | שרת (candidate) | ממשק | אינטגרציה | בדיקות | חסמים | מה נשאר | ראיה | קומיט |
|---|---|---|---|---|---|---|---|---|---|
| אמת בלשונית פיצ'רים (בונוס, הפתעה נעולה, רצף, שעת כפל) (נבדק) | `Features.tsx`, `OwnerCards.tsx` | קיים + R49 | כן | demo + live | ws-participant-ui (3) | — | — | p2_participant_gamification_proof_pwa.md | 613a30c |
| משימות מתקדמות: שלבים, נפתחת אחרי, קבוצתית, משותפת (נבדק · להפעלה) | `participantKit*`, `RuleTag`, `MyArea` | R59 | עורך בעלים, תגיות ונעילות | `participant-missions`, `admin-mission-rules` | pg17 R59, node r59, vitest | R59, פריסת campaign-api, טוקן `mission-rules` | התקדמות משותפת לא בדף הקבוצה/הציבורי | p2_participant_gamification_proof_pwa.md | 9f4c6f4, 5277eec, 613a30c |
| הוכחה בתמונה: דחיסה, העלאה, ניסיון חוזר, טקסט לקטינים (נבדק · להפעלה) | `imageCompress`, `proof.ts`, `ProofSheet` | R3 + campaign-proof | כן | live מאחורי `private-proof` | kit + UI + proof-flow | פריסת campaign-proof + סודות R2 | בדיקת מצלמה אמיתית | p2_participant_gamification_proof_pwa.md | e034109 |
| צפייה בתמונות ע"י בעלים ומדריך (נבדק · להפעלה) | `ProofViewer`, Tasks, StaffPage | campaign-proof `read` | כן | `private-proof` | UI test (demo) | פריסה | — | p2_participant_gamification_proof_pwa.md | 613a30c, fed4d98 |
| שמירה ומחיקה של תמונות (30 יום, מחיקה בדחייה) (נבדק · להפעלה) | R59, campaign-proof retention/policy, `ProofPolicyCard` | R59 | כרטיס בעלים | `x-proof-action: retention` | pg17 R59, node | מתזמן + `GIVEMITZ_PROOF_RETENTION_KEY` | — | p2_participant_gamification_proof_pwa.md | 9f4c6f4, 5277eec |
| F1: הגדרת תמונה למשימה ע"י הבעלים (נבדק · להפעלה) | `feature-policy.mjs` (`proofMode`), liveAdapter | R3 | חלון משימה | `private-proof` | node + live-adapter | פריסת campaign-proof, בדיקה מקצה לקצה ב-staging | — | p2_participant_gamification_proof_pwa.md | 5277eec |
| אזור אישי (הישגים, דירוג פרטי, היסטוריה, תיבות, פרסים) (נבדק) | `MyArea.tsx`, `slots.tsx` | קיים | כן | demo + live | UI test | — | — | p2_participant_gamification_proof_pwa.md | 613a30c |
| תור אופליין עם אותו מזהה (נבדק) | `useParticipant.ts` | אידמפוטנטיות קיימת | באנר + היסטוריה | demo + live | offline test (4) | — | — | p2_participant_gamification_proof_pwa.md | e034109 |
| PWA (manifest, אייקונים, service worker של המעטפת) (נבדק) | `scripts/pwa-plugin.ts`, `pwa.ts` | אין | התקנה באזור האישי | כל הבילדים | kit test | — | התקנה במכשיר אמיתי | p2_participant_gamification_proof_pwa.md | e034109 |
| בית ספר: מי מדווח לכל משימה (עצמי / מורה / שניהם) (נבדק · להפעלה) | `gm_r63_task_modes`, טריגר שער | R63 | פאנל › משימות | `school-admin task-mode` | pg17 R63, node, vitest | R63, טוקן `schools` | — | p2_schools.md | 2241e6d, 2af1826 |
| סימון ע"י מורה (אחד ליום, דרך gm_approve, ביטול) + צ'ופר דרך gm_adjust_score (נבדק · להפעלה) | `gm_r63_teacher`, `TeacherPage.tsx`, `markQueue.ts` | R63 (+תיקון gm_adjust_score) | `#/teach/<id>` | `school-teacher` | pg17 §7-9, vitest (כולל outbox) | כמו מעלה | בדיקה בטלפון | p2_schools.md | 2241e6d, 2af1826 |
| ייבוא תלמידים xlsx/csv (שדות מינימליים, PII נזרק, אידמפוטנטי) (נבדק · להפעלה) | `rosterFile.ts`, `ImportWizard.tsx` | R63 | פאנל › ייבוא | `school-admin import` | pg17 §2, vitest (6 קבצים) | כמו מעלה | — | p2_schools.md | 2af1826 |
| שיוך תלמיד: כרטיס QR אישי או קוד כיתה + שם (נבדק · להפעלה) | `ClaimPage.tsx`, `PrintCards.tsx` | R63 | `#/claim/<slug>` | `participant-school-*` | pg17 §5, vitest | Turnstile + `GIVEMITZ_RECOVERY_DERIVATION_SECRET` | — | p2_schools.md | 2af1826 |
| מחיקת תלמיד וכל המזהים (נבדק · להפעלה) | `gm_r63_erase` | R63 | פרטיות להורים | `school-admin remove-student` | pg17 §11 | כמו מעלה | — | p2_schools.md | 2241e6d |
| נוכחות לכיתה + פס בטלוויזיה לצוות מחובר (נבדק · להפעלה) | `AttendanceView`, `SchoolTvStrip` | R63 `gm_r63_stats` | פאנל › נוכחות | `school-stats` | pg17 §10 | כמו מעלה | פרסום ציבורי (החלטה 29); לא במסך התובנות | p2_schools.md | 2af1826 |
| תבנית "למידה מרחוק" + תיבת שבוע (נבדק) | `library.ts`, `WeekBox` | R56 לתיבה | `#/new`, פאנל | `boxes.save` | vitest | טוקן `surprise-boxes` לתיבה | המחולל לא קובע מצבי דיווח | p2_schools.md | db54f31 |

## 6. רכישות, ניהול פלטפורמה ושיווק
| יכולת | קוד | שרת (candidate) | ממשק | אינטגרציה | בדיקות | חסמים | מה נשאר | ראיה | קומיט |
|---|---|---|---|---|---|---|---|---|---|
| היסטוריית רכישות + שחזור "שולם ולא הופעל" (נבדק · להפעלה) | `live/commerce.ts`, `PurchasesPage.tsx` | R60 `gm_r60_owner_commerce` | `#/purchases` | commerce-api | pg17 R60, node r60-commerce, vitest | R60, פריסת commerce-api, `GIVEMITZ_R60_COMMERCE_ENABLED`, טוקן `commerce` | — | p2_commerce_journeys_admin_marketing.md | 9a916f3, e120eee |
| תשלום שננטש (ביטול אחרי 15 דק'), נכשל, חזרה מתשלום (נבדק · להפעלה) | purchases + `PayReturnPage` | R60 `cancel-pending` | כרטיס ברכישות | commerce + billing | pg17, node journey | כמו מעלה + sandbox | תוקף דף Grow | p2_commerce_journeys_admin_marketing.md | e120eee |
| תשלום כפול / מאוחר → חריגה לטיפול (נבדק · להפעלה) | `grow-make-billing` + R60 | `gm_r60_record_payment_exception` | קונסולה › רכישות | Make: חוקי ניסיון חוזר | pg17, s40, node | פריסה מחדש של grow-make-billing | ההחזר עצמו ב-Grow | p2_commerce_journeys_admin_marketing.md | 9a916f3 |
| בקשת שירות / החזר (נבדק · להפעלה) | `AskModal` | `service-request(s)` | רכישות | commerce | pg17, node, vitest | נוסח מדיניות החזר (החלטה 35) | — | p2_commerce_journeys_admin_marketing.md | e120eee |
| קופונים + הסכמי ארגון + מקור מחיר אחד (נבדק · להפעלה) | `CouponBox`, `priceCatalog.ts`, `usePublicPrices` | R60 (`gm_campaign_discounts`, `gm_r60_public_prices`) | חלון רכישה, מחירים | commerce + admin | pg17, node, vitest | כמו מעלה | — | p2_commerce_journeys_admin_marketing.md | e120eee |
| קונסולת ניהול פלטפורמה (לקוחות, רכישות, חריגות, תמיכה, תקלות, אנומליות, קופונים, הסכמים, זכאויות, מחירים, עומס, עבודות, יכולות, ביקורת; aal2 + MFA טרי לכתיבה) (נבדק · להפעלה) | `pages/control/admin/*` | R60 `gm_r60_admin` | `#/control` | platform-admin | pg17, node r60-admin, vitest admin-console, a11y | R60, פריסת platform-admin, `GIVEMITZ_R60_ADMIN_ENABLED`, MFA, טוקן `admin-console` | — | p2_commerce_journeys_admin_marketing.md | afd7718 |
| 10 דפי נחיתה לקהלים (`/for/<slug>/`, OG, JSON-LD, sitemap) (נבדק · להפעלה) | `content/audiences.ts`, `AudiencePage.tsx`, `scripts/marketing-pages.ts` | סטטי | `/for/<slug>/` | `VITE_GM_PUBLIC_ORIGIN` | vitest audience-pages, a11y, route budget | דומיין ואחסון | בדיקת נוסח (החלטה 39) | p2_commerce_journeys_admin_marketing.md | 5fe8b83 |
| קופה (Grow + Make) (נבדק, סגור) | `grow-make-billing` | R50/R51 | סגורה | טוקן `billing` | s40, node journey | sandbox מלא | תשלום sandbox מקצה לקצה | p2_commerce_journeys_admin_marketing.md | (שלב 1) |

## 7. תשתית, אבטחה, ביצועים, מותג ו-MCP
| יכולת | קוד | שרת (candidate) | ממשק | אינטגרציה | בדיקות | חסמים | מה נשאר | ראיה | קומיט |
|---|---|---|---|---|---|---|---|---|---|
| מגבלות שימוש לפי רשת ולפי credential (429 + Retry-After, טקסט המתנה בעברית) (נבדק · להפעלה) | `_shared/abuse-guard.mjs` ב-campaign-api, commerce-api, campaign-proof | R62 | הודעת המתנה | זיכרון תמיד; DB אחרי R62 | pg17 R62, node r62 (10), vitest (4) | R62, פריסות | לאמת את כותרת ה-IP האמיתית ב-Edge | p2_infra_abuse_limits.md | 882f1d3 |
| CSP וכותרות אבטחה (בלי unsafe-eval, סקריפטים מוצמדים ב-hash) (נבדק · להפעלה) | `scripts/security-headers.ts` | — | — | `_headers` ל-Cloudflare Pages | vitest (6) + כל בילד | הארטיפקט מתעלם מ-`_headers`; צריך Cloudflare Pages | בדיקה בדפדפן | p2_infra_csp_headers.md | c322f93 |
| התאוששות רשת (קריאות חוזרות ×2, החזרת מתג שנכשל, מסך שגיאה למסלול) (נבדק) | `live/retry.ts`, `RouteBoundary.tsx` | — | מסכי שגיאה | live + demo | vitest (6) | — | — | p2_infra_network_recovery.md | ada6bbf |
| ביצועים (טעינה ראשונה 116.0→98.7 KB gz, דשבורד 152→69 KB, R58 26k→1.8k buffers ב-100 קמפיינים) (נבדק) | `lazyApi.ts`, לשוניות עצלות, `screens_p2.sh` | R62 (plan setting) | — | — | vitest מלא, כלי מסכים | — | Lighthouse בדפדפן | p2_infra_performance.md | d32b18f |
| גיבוי ושחזור לקמפיין (נבדק) | `tools/p2_infra/campaign_backup.py`, `docs/BACKUP_RESTORE_HE.md` | — | — | מחשב הבעלים | backup_roundtrip PASS | — | הבעלים מריץ | p2_infra_backup_restore.md | d32b18f |
| נגישות שלב 2 (axe על 19 מסלולים, h1 אחד, סדר טאב, ניגודיות) (נבדק) | תיקונים + `check-contrast.mjs` | — | 4 תיקונים | — | vitest (20), contrast 143 כללים 0 מתחת ל-AA | — | קורא מסך, 320 px חזותי | p2_infra_a11y.md, p2_brand.md | 21aafdb |
| פונטי מותג בכל בילד: לוגו Bingo (subset 8.1 KB), Polin ראשון בכל 7 המשקלים כשהקבצים קיימים, Heebo כגיבוי (נבדק בדפדפן · להחלטה) | `scripts/brand-fonts.ts`, `fonts.css`, `check-font-licence.mjs` | — | כל המסכים | plugin של vite | brand-fonts (6), design-system | רישיונות Polin ו-Bingo (החלטות 35-36) | רישיון web ל-Polin וקבצי Condensed | p2_brand.md | 565cb6e |
| חוזה עיצוב אחד לכל המסכים: טוקנים, קומפוננטות kit, מסגרת מסך אחידה, הסטודיו כלול (נבדק בדפדפן) | `docs/DESIGN_CONTRACT.md`, `src/styles/tokens.css`, `components/ui`, `scripts/check-design-tokens.mjs` | — | כל המסכים | — | design-tokens, unity-ui, axe 320–1440 | — | בדיקה בטלפון אמיתי | evidence/design-consistency/DEVIATIONS.md | fd95182, f112c4f |
| התיבה של הבעלים: שכבות מהתמונה, המתנה מחזורית, פתיחה רציפה, 12 צלילים מאסטרים, כפתור דוגמה בהדגמה (נבדק) | `features/boxes/{hero,renderer,palette,sound,sfxPlan}.ts`, `assets/boxes/{hero,sfx}`, `scripts/boxes-sfx.py` | אין (מציג תוצאת R56) | פותחן, דף הבית בהדגמה | WebM Opus + MP3, טעינה אחרי מגע | boxes-hero (10), boxes-motion | — | האזנה ו-fps בטלפון אמיתי | p2_herobox_owner_chest.md, p2_boxsound_sfx.md, boxes-hero/*.mp4 | 7f0dd40, cea436d |
| מעבר מותג על מסכי שלב 2 (13 מסכים על מערכת העיצוב) (נבדק) | `system.css` + מסכים | — | 13 מסכים | — | brand-lint (8) | אין צילומי מסך | מנהל התיבות (chrome) | p2_brand.md | 3abc599, a380adc |
| MCP: 8 כלי קריאה חדשים + 3 של S50, מבוקרים (נבדק · להפעלה) | `givemitz-mcp/{tools,core}.mjs`, `index.ts` | R66 `gm_r66_mcp_call` | מחבר ב-Claude | `GIVEMITZ_MCP_*` | node r66-mcp, s50-mcp, pg17 R66 | R66, פריסת givemitz-mcp, OAuth server | — | p2_mcp.md | 171d797 |
| MCP: 5 כלי טיוטה (שום דבר לא מתפרסם בלי לחיצה) + מגבלות + ביקורת (נבדק · להפעלה) | `tools.mjs`, `_shared/generator-core.gen.mjs` | R66 `gm_r66_mcp_draft_save`, `gm_r66_limit` | — | `GIVEMITZ_MCP_DRAFT_CLIENT_IDS` | r66-mcp, mcp-core-parity, pg17 R66 | כמו מעלה | תזמון `gm_r66_mcp_cleanup` | p2_mcp.md | 171d797 |
| תיבת "טיוטות מ-Claude" + דף הסכמה בעברית (נבדק · להפעלה) | `features/mcp/{ClaudeDrafts,ClaudeConnectPage}.tsx` | R66 דרך campaign-api | דשבורד, הקמפיינים שלי, `#/connect/claude` | טוקן `mcp-drafts` | mcp-drafts.test.tsx | פריסת campaign-api, הפעלת OAuth server | בדיקת זרימה אמיתית | p2_mcp.md | 1cd7bf8 |

## בדיקות על הראש (`4d5541d`)
- `python3 backend/operations/r34_verify_release.py` → `VERIFIED SOURCE ONLY: 46 baseline migrations, 40 ordered candidates, 3 manual operator files.` (הורץ ב-ws-docs).
- `node --test tests/*.test.mjs` (backend/unified) → `# pass 685 # fail 0` (הורץ ב-ws-docs).
- vitest 541 ו-pg17 43/44 (r35 נדחה ע"י ה-preflight שלו, D11): לפי ריצת המאחד בסבב 4. ראיית pg17 האחרונה בקובץ: p2_city.md (`TOTAL pass=43 fail=1`).
- אין בדיקה בדפדפן אמיתי, בטלפון או מול staging לאף יכולת של שלב 2.
