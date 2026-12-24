# GiveMitz Live: live quizzes (חידונים חיים)

Status: built and tested in demo, plus on a local Postgres. **NOT live on staging.** That needs owner approval for
R72, the campaign-api deploy, and the secrets listed below. Commercial status: COMMERCIAL NO GO (unchanged).

## 1. What exists (in code, tested)

| Area | Where | State |
|---|---|---|
| Quiz rules (states, points, views, report) | `src/features/quiz/engine.ts` (one source) → `_shared/live-quiz-engine.gen.mjs` (generated; parity test) | done, unit tested |
| Demo store (same rules; labelled simulated players) | `src/api/demoQuiz.ts` | done |
| Live client | `src/api/live/quiz.ts`, `src/api/quiz.ts` | done; not run against a live server |
| Server routes | `backend/unified/supabase/functions/_shared/live-quiz.mjs`, registered in `campaign-api/index.ts` | done; tested against local Postgres |
| Database | `backend/unified/supabase/candidates/r72_live_quiz_candidate.sql` | **candidate, NOT APPLIED** (applied on a disposable local Postgres with all 45 migrations) |
| Player screen | `#/q/<code>` `src/features/quiz/PlayPage.tsx` | done |
| Code entry | `#/q` `JoinPage.tsx` | done |
| Host control room | `#/host/<campaign>/<run>` `HostPage.tsx` | done |
| Projector | `#/qtv/<code>` `ScreenPage.tsx` | done |
| Owner: list, editor, reports | Dashboard → "חידונים חיים" `QuizTab.tsx` | done |
| Add-ons center | Dashboard → "תוספות" (was "פיצ׳רים והפתעות") `features/addons/*` | first add-on (live quiz) |
| Campaign page card | `features/quiz/Teaser.tsx` | done |
| Characters | `avatars.tsx`: 12 original SVG characters × 8 colours × 8 accessories | done |
| Sound | `band.ts` (original tracks and effects, synthesised on the device: no files, no licences), `sound.ts` (clock, 3 volumes, ducking for the host) | done; levels measured offline, never judged by ear on a real hall system |
| The show | `beat.ts` (timing rules), `stagefx.ts` (lights, one canvas), `show.tsx` + `show.css` (stage, reveal, race, podium) | done, see §9 |
| Host voice | `media.ts` + `admin-live-media` / `participant-live-media`: Cloudflare Realtime SFU, one-to-many | **written, NOT tested with a real SFU** |

## 2. Product flow

**Participant:** campaign page card or link `#/q/<code>` → if the device has no profile in that campaign: the
campaign's own join sheet (all campaign rules apply), then back to the quiz automatically → pick a character → lobby →
3-2-1 → question (the host reads it first, then the options open) → "התשובה נקלטה" only after the server confirmed it
("ממתינה לשליחה" while retrying) → leaderboard / reveal (with distribution) → podium → personal summary (score,
correct answers, achievements, campaign points, downloadable card) → back to the campaign.

**Host:** Dashboard → חידונים חיים → new (blank, ready quiz or pasted text) or edit → "הפעלה" (or "ניסיון" = no campaign
points) → control room: code, QR, link, WhatsApp; one big "next" button; emergency pause; +10 s; close now; void a
broken question; lock room; kick; to podium; cancel; full ranking and the correct answer in private; host voice panel
(mic default, camera premium, none).

## 3. Engine (server is the source of truth)

States: `LOBBY → STARTING → QUESTION_INTRO → QUESTION_OPEN → QUESTION_LOCKED → LEADERBOARD ⇄ ANSWER_REVEAL →
(QUESTION_INTRO | PODIUM) → COMPLETED`, plus `PAUSED` (from any active state, keeps the remaining time) and `CANCELLED`.
An open question whose time is up is effectively LOCKED without any message.

* Every change: `version + 1`, server time, run id. The host sends the version it saw plus a request id: a stale
  version gets `VERSION`; the same request id again is a no-op. A double tap or two hosts never move the game twice.
* Answers: one per player per question (PRIMARY KEY), judged in SQL with `clock_timestamp()`. Time = server receipt
  minus question open, minus a 400 ms grace. The device's clock is never trusted.
* Points: speed mode 1000 → 500 at the buzzer; accuracy mode 1000; double/none per question; streak +100 per
  consecutive correct, up to +500; wrong = 0, never negative.
* Order: score, then correct answers, then total answer time. Truly equal = shared rank (shared winners).
* Teams use the campaign's groups: sum, or average per player (default, fair to small classes).
* Campaign points: once per player when the host completes the run, written as `gm_score_adjustments` rows (the
  existing ledger) with a request id derived from run+player, plus `gm_r72_awards` (PK). Practice runs: none.
  Rule: participation + floor(score × rate / 100) + place bonus, capped (default 200, hard max 5000).
* Void: the question's points, correct count, answered count and time leave every total; audited.
* Kind wording only: the podium and board never list zero-point players while someone scored; achievements are positive.

## 4. Realtime and cost

* Timers run on each device from `endsAt` + measured clock offset. No per-second messages.
* Answers are never broadcast. The host sees an aggregated "answered" count (2 s poll of one row, host only).
* Every state change pushes the public view ONCE on a private topic `quiz:<run>` (`realtime.send` inside the commit).
  Readable only with a 4-hour token for that run (claim `quiz_run`), minted by campaign-api; nobody can send on it.
* The public view is computed at commit time and stored, so every read is one row.
* A phone reads for itself only what a push cannot carry: its own result. Which question a number belongs to is decided in one place
  (`src/features/quiz/mine.ts`), and so is whether to read again.
* Without the realtime secret, or while the connection is down, the same view is polled. A hidden tab asks three times less, a game
  that was left standing asks less and less, and a finished game is never asked about again.

Calls to the server per player (rules in `sync.ts`; checked in `tests/quiz-sync.test.ts`). "A minute" is while the state lasts, tab visible:

| State | With push | Without push, a minute |
|---|---|---|
| Joining | 2 (join, and one read after connecting) | 1 |
| Lobby | under 1 a minute | about 10 |
| Question being read, answers coming up | 0 | about 26 |
| Question open | 0, and 1 for the answer | about 17, and 1 for the answer |
| Time is up | 0 | about 26 |
| Reveal | 1, spread over 1.5 s | about 17 |
| Leaderboard | 0 (the rank came with the result) | about 17 |
| Paused | 1 in two minutes | about 9 |
| Podium | 1, spread over 4 s | about 5 |
| Finished or cancelled | 1 last read (finished only), then none and the connection closes | none |

With push, a state that stands still for more than a minute adds one safety read a minute. A new token is asked for every 14 minutes. When the
host takes somebody out, every phone reads once (spread over 3 s), because only a read tells a player that it was them.
With a `campaign-api` from before this change the rank comes only with the leaderboard, so there are two reads per question, not one.

500 players, 20 questions, push on: 10,000 reads of results + 10,000 answers + about 2,500 for joining, podium and end. It was about 70,000
reads: every answer option that the host brought up made every phone read. These are counts from the rules, not a measured bill.
Pushes: about 9 state changes per question with four answers (one for each answer that comes up) × 20 × 500 = 90,000 deliveries.

* The clock of a phone is the largest offset measured, because a message can only be late (`clock.ts`). It is measured again after a sleep.
* A pause is not thinking time: on resuming, the answer clock goes on from where it stopped. An answer that was on its way when the host
  paused is kept on the phone and sent by itself when the question goes on.
* The big screen gets the pushes too (a listen-only token), and polls only while a question is open, for the "answered" count.

Supabase limits (checked 14.12.2026, https://supabase.com/docs/guides/realtime/limits):

| | Free | Pro |
|---|---|---|
| Concurrent realtime connections | 200 | 10,000 |
| Messages per second | 100 | 2,500 |
| Channel joins per second | 100 | 2,500 |

Free can hold one quiz of up to ~200 connected phones for the whole project. 500 players needs Pro.
If every delivery counts as a message (the docs do not say it outright), a 500-player push is 500 messages in one
second: over Free's 100/s, inside Pro's 2,500/s. To verify on staging before relying on it.

## 5. Host voice: media

Cloudflare Realtime SFU (chosen): $0.05/GB egress after the first 1,000 GB per month (shared with TURN), no
per-minute charge (https://developers.cloudflare.com/realtime/sfu/platform/pricing/). We are already on Cloudflare.
The app id and secret stay on the server. The host publishes ONE track; every listener pulls it from Cloudflare (no
peer-to-peer fan-out). Opus mono, 24 kbps, DTX, FEC. Hiding the video closes that track at the SFU.

Audio egress per hour ≈ kbps × 3600 / 8 / 1e6 GB per listener (before protocol overhead, ~+20%):

| Listeners | 24 kbps voice | 32 kbps voice | 432 kbps voice + 360p video |
|---|---|---|---|
| 100 | 1.1 GB | 1.4 GB | 19.4 GB |
| 300 | 3.2 GB | 4.3 GB | 58.3 GB |
| 500 | 5.4 GB | 7.2 GB | 97.2 GB |
| 1,000 | 10.8 GB | 14.4 GB | 194.4 GB |

At 24 kbps: 100 one-hour quizzes of 500 = 540 GB a month, inside the free 1,000 GB. 1,000 such quizzes = 5,400 GB →
4,400 GB × $0.05 ≈ $220 a month (≈ $0.0005 per participant-hour). Video at the same scale: 97,200 GB ≈ $4,810 a
month, which is why the camera is premium. These are calculations from list prices, not measured bills.
The background research report (LiveKit, other SFUs, full comparison) is the place to finish the comparison.

## 6. Measured (local Postgres, NOT production)

`backend/unified/tests/integration/`: the real routes and the real SQL on a disposable Postgres 16 with all 45
migrations. 2-core sandbox, local socket, pool of 40, everyone acting in the same instant (worst case), no network.

* Functional and security: 21/21 (version conflicts, idempotent taps, one answer, late answers, kick, void, pause,
  awards once, practice, one push per change, a credential of another campaign refused).
* 500 players, 5 questions: answer p50 175 ms / p95 424 ms / p99 468 ms; personal read p95 428 ms; host action
  p95 34 ms; join p95 860 ms; **0 lost answers, 500 awards, no doubles**.
* 1,000 players: answer p95 666 ms; read p95 923 ms; 0 lost.
* 3 quizzes × 300 at once: answer p95 275 ms; 0 lost.

Not measured yet: Supabase Edge cold starts and network, Supabase Free CPU, real Realtime fan-out, real SFU audio,
5,000 connections. These need the staging project on Pro, k6, and a real SFU app.

## 7. To turn it on (each step needs the owner's "כן")

1. Apply `r72_live_quiz_candidate.sql` to staging (after `reject_ledger_mutation()` and `gm_score_adjustments` exist: they do).
2. Deploy `campaign-api` (routes + generated engine + the 128 KB bound for quiz saves only).
3. Build flag `VITE_GM_ACCEPTED` += `quiz-live`.
4. Optional push: Supabase function secret `GIVEMITZ_QUIZ_RT_SECRET` = the project's JWT secret (the owner pastes it),
   and `GIVEMITZ_PUBLISHABLE_KEY`. Without it everything works by polling.
   Since finish 2 (M2): apply `r90_quiz_realtime_role_candidate.sql` first. The tokens carry role `gm_quiz_rt` (no API access),
   `aud` `gm-quiz`, a random `sub` and last 15 minutes; host and player pages renew them on the open connection.
   The same secret signs the listener media handle (M1), so voice for listeners needs it too.
5. Optional voice: a Cloudflare Realtime app; secrets `GIVEMITZ_CF_RT_APP_ID`, `GIVEMITZ_CF_RT_APP_SECRET`,
   `GIVEMITZ_QUIZ_MEDIA_ENABLED=true`. Camera: `GIVEMITZ_QUIZ_VIDEO_ENABLED=true` (premium decision).
6. Supabase Pro before any quiz above ~200 connected phones.

## 8. Not done yet (honest list)

* The real Cloudflare SFU (our own code is checked end to end in the browser with a stand-in relay, `e2e/tests/21-host-voice.spec.ts`), bitrate adaptation tuning.
  Host and listeners reconnect by themselves (`HostVoice.tsx`, `keepListening`), checked with pretend connections only. The game does not pause when the host's voice falls.
* Hand-over of hosting to a sub-host from the UI (the server already lets an active campaign manager host).
* Excel (.xlsx) import (CSV works; Excel "save as CSV"). Pictures in questions (emoji only).
* Plans, quotas and usage metering for quizzes and media; platform-admin view of quiz usage and cost.
* Lobby reactions are local to each phone (not shared), on purpose, to save messages.
* Rename "תוספות" / move other tools into add-ons; the dashboard overview "quiz starting soon" card.
* Load tests on real infrastructure (k6/Artillery), media load tests, 5,000-connection test.

## 9. The show (22.12.2026)

Front end only: the same public view, no new messages, no server change, no SQL.

* **One beat.** Music, lights and characters run on 120 BPM counted from the server clock (`clockOffset`), so the phones and the big screen
  pulse together without a message. Accuracy = the accuracy of the clock measurement (network delay), not measured in a real hall yet.
* **The frame is the clock.** While a question is open the screen's frame burns down (green, yellow, red). The number stays beside it.
* **The phone is part of the picture.** After answering, the whole phone turns into the answer's colour and shape.
* **Reveal in beats.** Wrong answers leave one by one (the most chosen last), then the right one is hit. Same plan on phones and screen
  (`revealPlan`). A phone waits for its own numbers of this question before saying "right" or "wrong".
* **Race instead of a table.** Rows start at the previous place and score and run to the new ones. The headline states only real changes.
* **Hall or home.** The player picks once: in the hall the phone is quiet (effects only), at home it plays the music.
* **Music follows the clock.** Layers join as the time runs out; while the host reads the question the band almost stops.
* Reduced motion: still picture, answer at once, whole podium at once. Tests: `tests/quiz-show.test.tsx`.

## 10. The studio and the control room (22.12.2026)

Front end only: same API, same server steps.

* **Editor** (`QuizEditor.tsx`, rules in `studio.ts`): full screen; the question is edited where it is shown. Autosave with one request at a
  time, retry, undo/redo, a draft kept on the device until the server has it, and the phone's Back button closes the editor.
* **Pasted questions** (`questionsFromText`): numbered or not, lettered/numbered/bulleted answers, a mark on the answer or an answer line,
  true/false, cells from Excel and a Kahoot sheet. Nothing is guessed: a question without a marked answer comes in as "missing". There is also a
  ready request to give to any AI chat; the app itself calls no AI and pays nothing.
* **Pace** (`pace.ts`): smart (default; one tap opens a question, it closes when everybody answered), automatic, manual. The host's page sends the
  same `next`/`close` steps the button sends, so there is no server timer: if the host's page is closed, the quiz waits for the host.
  Starting, resuming and finishing (campaign points) are always the host's tap.
  A double tap is one step. A press while the last step is on its way is kept (one) only where nothing can be skipped: the next answer, or on from a
  question that is closing. Anything else the host confirms (taking somebody out, cancelling a question, the voice) is done even if the game moved on meanwhile.
* **Control room** (`HostPage.tsx`): one button that says what is next, on a phone too. Sound effects (`fx`) are now shown on live quizzes as well
  (needs R76 and the 22.12 campaign-api deploy; both are on staging).
* **From afar or at an event** (owner, 22.12): the usual quiz is remote, everyone at home on a phone hearing the host, so that is the default for
  the host and the player. The voice needs section 5 (Cloudflare Realtime) switched on. The big screen belongs to an event.
* **One screen or two** (`HostPage` + `ScreenPage tools`): with one mirrored computer the host works inside the big screen itself (next, pause,
  back to the control room; the right answer is not shown before the reveal). With two, the big screen opens in a window of its own.
* **Practice** (`practice.ts`): in this browser only, with simulated players. Works in a draft campaign and without a server, and is in no
  campaign's list. A **rehearsal** with real phones is a server run marked `practice`, and like every room it needs an active campaign.
* **Entry** (`#/q`, `PlayPage`): the code is checked on the code screen. A registered participant never waits for the campaign's public page;
  only its name is read from there. Someone new still goes through the campaign's join, which needs that page.
