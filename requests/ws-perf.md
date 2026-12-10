# Requests from worker 5 (perf + security), branch `claude/ws-perf`

Nothing here is applied. Each item says who should apply it. Evidence: `backend/unified/evidence/unified/w5_security_review.md`,
`w5_load_and_explain.md`, `w5_advisors.md`.

## For the integrator (shared files / deliverables)

1. **`dist-public/` is stale in git** (only the baseline commit 506d1d1 tracks 8 files of it). I did not commit a rebuilt
   `dist-public` (every worker's build would conflict). After the last merge, run `npm run build:public` once and commit the
   result if `dist-public` is meant to be a tracked deliverable. The public build now also emits `_headers` (Cloudflare Pages /
   Netlify format: immutable cache for `/assets/*`, nosniff, Referrer-Policy, X-Frame-Options SAMEORIGIN).
2. **`src/api/live/mappers.ts` (shared):** snapshot V2 missions may now carry `proof_mode` (`'NONE'|'OPTIONAL'|'REQUIRED'`,
   absent when the server does not report it). Map it only when present, e.g. in the V2 mission mapper:
   ```ts
   ...(m.proof_mode === 'NONE' || m.proof_mode === 'OPTIONAL' || m.proof_mode === 'REQUIRED' ? { proofMode: m.proof_mode } : {}),
   ```
   and add `proofMode?: 'NONE' | 'OPTIONAL' | 'REQUIRED'` to the public mission type in `contracts.ts`. Per the capability rule,
   the UI shows "needs a photo" only when the field is present and not `NONE` (worker 2's screen).
3. **Release plan:** no new candidate from W5 (candidates are worker 1's). Nothing to add.
4. **Coordination:** W5 already changed `snapshot-publisher/index.ts` (V2 allowlist passes `proof_mode`) and
   `campaign-seo/index.ts` (shell cache). If worker 1 also touches these files, keep W5's hunks.

## For worker 1: `campaign-api/index.ts` (exact diff, tested)

Applying this diff, the backend suite gives 540/541: test `s38-private-operations.test.mjs:39` ("S39 media rejects
oversized logo...") calls the legacy upload route, which is now off by default. Update that test to set
`GIVEMITZ_LEGACY_STORAGE_UPLOAD_ENABLED=true` in its env stub, and add one assert that it returns 409 `MODULE_LOCKED`
without the flag. Findings S2-S6 in the security review.

```diff
--- a/backend/unified/supabase/functions/campaign-api/index.ts
+++ b/backend/unified/supabase/functions/campaign-api/index.ts
@@ -185,8 +185,13 @@
   const size=Number(req.headers.get('content-length')||0);
   if(size>MAX_REQUEST_BYTES)return respond({error:'Request too large'},413,origin);
   try{
-    const raw=await req.text();
-    if(new TextEncoder().encode(raw).length>MAX_REQUEST_BYTES)return respond({error:'Request too large'},413,origin);
+    // Bounded read: a chunked body (no content-length) is cut off at MAX_REQUEST_BYTES instead of buffered whole.
+    const reader=req.body?.getReader();if(!reader)return respond({error:'Invalid object'},400,origin);
+    const chunks:Uint8Array[]=[];let total=0;
+    try{for(;;){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>MAX_REQUEST_BYTES)return respond({error:'Request too large'},413,origin);chunks.push(value);}}
+    finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
+    const bytes=new Uint8Array(total);{let o=0;for(const c of chunks){bytes.set(c,o);o+=c.byteLength;}}
+    const raw=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
     const b=JSON.parse(raw);
     if(!b||typeof b!=='object'||Array.isArray(b))return respond({error:'Invalid object'},400,origin);
     // Direct public SQL reads are operationally unsafe as a viewer fallback:
@@ -456,7 +461,11 @@
         p_run:run,p_profile:profile,p_credential_hash:await tokenHash(token)
       });
       if(error)throw error;
-      return respond({progress:data},200,origin);
+      // Field allowlist, like the other participant routes: a new SQL field never reaches the browser unreviewed.
+      const n=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)?v:0;
+      if(!data||typeof data!=='object'||Array.isArray(data))throw new Error('Invalid progress acknowledgment');
+      return respond({progress:{score:n(data.score),entries:n(data.entries),impact:n(data.impact),approved:n(data.approved),pending:n(data.pending),
+        goal_enabled:data.goal_enabled===true,goal:Number.isSafeInteger(data.goal)?data.goal:null}},200,origin);
     }
     if(b.action==='participant-set-goal'){
       // R48: the participant's private personal goal. Needs candidates/r48_personal_goal_candidate.sql; the database validates again.
@@ -621,6 +630,9 @@
       return respond({participant:{profile_id:data.profile_id,group_id:data.group_id,unchanged:data.unchanged}},200,origin);
     }
     if(b.action==='admin-media-upload-url'){
+      // Legacy path: raw bytes into a public bucket (no re-encode, so photo metadata such as GPS stays public).
+      // The app uploads through campaign-media (canonical PNG). Off unless explicitly re-enabled.
+      if(Deno.env.get('GIVEMITZ_LEGACY_STORAGE_UPLOAD_ENABLED')!=='true')return respond({code:'MODULE_LOCKED',error:'Use campaign-media.'},409,origin);
       const campaign=uuid(b.campaign_id),kind=b.kind,contentType=b.content_type,bytes=b.bytes;
       if(!campaign||!['cover','logo'].includes(kind)||!['image/webp','image/jpeg','image/png'].includes(contentType)||!Number.isSafeInteger(bytes)||bytes<1||bytes>(kind==='logo'?524288:2097152))return respond({error:'Invalid media request'},400,origin);
       const {data:path,error}=await api.rpc('gm_admin_media_path',{p_owner:user.id,p_campaign:campaign,p_kind:kind,p_content_type:contentType,p_bytes:bytes});
@@ -852,6 +864,7 @@
         unchanged:data.unchanged}},200,origin);
     }
     if(b.action==='admin-pending-submissions'){
+      if(Deno.env.get('GIVEMITZ_LEGACY_PENDING_READ_ENABLED')!=='true')return respond({code:'MODULE_LOCKED',error:'Use admin-submission-queue.'},409,origin);
       const id=uuid(b.campaign_id);
       if(!id)return respond({error:'Invalid campaign'},400,origin);
       const {data:org,error:orgErr}=await api.from('organizations').select('id').eq('owner_id',user.id).maybeSingle();
@@ -961,7 +974,7 @@
     }
     if(b.action==='approve-submissions-batch'){
       if(!Array.isArray(b.submission_ids)||b.submission_ids.length<1||b.submission_ids.length>20||
-        b.submission_ids.some(x=>!uuid(x))||new Set(b.submission_ids).size!==b.submission_ids.length)
+        b.submission_ids.some(x=>!uuid(x))||new Set(b.submission_ids.map((x:string)=>x.toLowerCase())).size!==b.submission_ids.length)
         return respond({error:'Invalid approval batch'},400,origin);
       const {data,error}=await api.rpc('gm_approve_batch',{
         p_owner:user.id,p_submission_ids:b.submission_ids
@@ -970,7 +983,9 @@
       return respond({results:data},200,origin);
     }
     if(b.action==='approve-submission'){
-      const {data,error}=await api.rpc('gm_approve',{p_owner:user.id,p_submission:safe(b.submission_id,80)});
+      const submission=uuid(b.submission_id);
+      if(!submission)return respond({error:'Invalid report'},400,origin);
+      const {data,error}=await api.rpc('gm_approve',{p_owner:user.id,p_submission:submission});
       if(error)throw error;
       return respond({result:data},200,origin);
     }
```

## For worker 1: SQL (new candidate, next free number, with drift guards)

Measured on the local PG16 load DB (50 campaigns x 120 participants, see `w5_load_and_explain.md`). Each change was applied
to the throwaway DB only and gave identical output (md5 of the result compared). Drift-guard md5s below are
`md5(pg_get_functiondef(...))` on 46 migrations + R3..R51 (local PG16, same convention as R48/R51). If an earlier new
candidate (e.g. proof_mode in V2) replaces one of these functions first, recompute.

| Function | md5(pg_get_functiondef) at R51 |
|---|---|
| `gm_approve_batch(uuid,uuid[])` | `862b74ec1cf10b733044cfd8ba87608f` |
| `gm_s45_team_dashboard(uuid,uuid)` | `c927db4f95410615f555ef2cf85c111c` |
| `gm_public_snapshot_payload(uuid)` | `5af6f2ed74af1408958efa62cb7bbbb5` |
| `gm_public_snapshot_payload_v2(uuid)` | `b23c9b7b0f7dc09a4ba38ea8282746de` |

### R-SQL-1 (Medium): one lock order in `gm_approve_batch` (deadlocks between reviewers)
Insert right before `foreach v_id in array p_submission_ids loop`:
```sql
 -- One lock order for every batch (participant rows, then reports), so two reviewers of the same
 -- campaign wait briefly instead of deadlocking (each deadlock cost 1 s and returned RETRY).
 PERFORM 1 FROM public.participant_profiles p WHERE p.id IN (SELECT s.profile_id FROM public.submissions s WHERE s.id=ANY(p_submission_ids)) ORDER BY p.id FOR UPDATE;
 PERFORM 1 FROM public.submissions s WHERE s.id=ANY(p_submission_ids) ORDER BY s.id FOR UPDATE;
```
Same rows `gm_approve` already locks (`submissions ... FOR UPDATE` before its ownership check; the profile row inside
`gm_s42_review_allowed` and the ledger trigger `gm_stamp_ledger_group`), only earlier and sorted. Ids are random UUIDs, so a
caller cannot aim this at other tenants' rows. Result: 4 reviewers x 20 reports on one campaign 4.1-4.2 s and 5 RETRY ->
0.07-0.18 s and 0 RETRY. Optional follow-up: `gm_s42_review_allowed` and `gm_stamp_ledger_group` lock the profile
`FOR UPDATE` only to keep `group_id` stable; `FOR SHARE` would let two reviewers proceed in parallel (check no path later
upgrades the same row in the same transaction).

### R-SQL-2 (Medium): `gm_s45_team_dashboard` reads every participant of the platform
In the generic plan (after 5 calls on a pooled connection) the `participants` and `pending` sub-selects seq-scan all of
`participant_profiles` and probe `submissions` once per row: 112 ms per call at 6,000 participants, growing with the whole
platform. Add the campaign key to both sub-selects:
```diff
-(SELECT count(*) FROM public.participations a JOIN public.participant_profiles p ON p.id=a.profile_id AND p.campaign_id=a.campaign_id WHERE a.run_id=r.id AND (g IS NULL OR p.group_id=g))
+(SELECT count(*) FROM public.participations a JOIN public.participant_profiles p ON p.id=a.profile_id AND p.campaign_id=a.campaign_id WHERE a.campaign_id=c.id AND p.campaign_id=c.id AND a.run_id=r.id AND (g IS NULL OR p.group_id=g))
-(SELECT count(*) FROM public.submissions s JOIN public.participant_profiles p ON p.id=s.profile_id AND p.campaign_id=s.campaign_id WHERE s.run_id=r.id AND s.status='PENDING' AND (g IS NULL OR p.group_id=g))
+(SELECT count(*) FROM public.submissions s JOIN public.participant_profiles p ON p.id=s.profile_id AND p.campaign_id=s.campaign_id WHERE s.campaign_id=c.id AND p.campaign_id=c.id AND s.run_id=r.id AND s.status='PENDING' AND (g IS NULL OR p.group_id=g))
```
112 ms -> 4.2 ms per call; identical output.

### R-SQL-3 (Low): snapshot feeds walk the whole run instead of the newest rows
`gm_public_snapshot_payload` (V1 feed, also called by V2) probes the ledger once per report of the mission (all pending and
approved reports of the run) to find 6 rows. Replace the feed's inner select:
```diff
-    select date_trunc('minute',s.created_at) as event_minute,m.title
-    from public.gm_effective_score_ledger s
-    join public.submissions sub on sub.id=s.submission_id and sub.run_id=r.id
-    join public.missions m on m.id=sub.mission_id and m.campaign_id=c.id
-    where s.run_id=r.id and s.created_at<=v_now-interval '120 seconds'
-    order by s.created_at desc limit 6
+    -- Walk this run's newest ledger rows (gm_score_recent_idx) and stop at 6. Adjustments have no
+    -- submission, so they never joined here; a run's ledger rows always join its report and mission.
+    select date_trunc('minute',s.created_at) as event_minute,m.title
+    from (select l.created_at,l.submission_id from public.score_ledger l
+          where l.run_id=r.id and l.submission_id is not null and l.created_at<=v_now-interval '120 seconds'
+          order by l.created_at desc limit 6) s
+    join public.submissions sub on sub.id=s.submission_id and sub.run_id=r.id
+    join public.missions m on m.id=sub.mission_id and m.campaign_id=c.id
+    order by s.created_at desc
```
Feed query 37 ms / 14,054 buffers -> 0.56 ms / 39 buffers (generic plan), same result.

`gm_public_snapshot_payload_v2` feed (12 rows with names): bound the ledger read before the joins:
```diff
-FROM public.score_ledger l JOIN public.submissions s ON s.id=l.submission_id AND s.campaign_id=l.campaign_id AND s.status='APPROVED' ...
+FROM (SELECT * FROM public.score_ledger l0 WHERE l0.campaign_id=c.id AND l0.run_id=r.id AND l0.created_at<=v_now-interval '120 seconds' ORDER BY l0.created_at DESC,l0.id DESC LIMIT 200) l JOIN public.submissions s ON s.id=l.submission_id AND s.campaign_id=l.campaign_id AND s.status='APPROVED' ...
```
(rest of the statement unchanged). One semantic edge: if more than 188 of the newest 200 ledger rows belong to archived
participants, the feed shows fewer than 12 items. Feed identical on 3 campaigns tested. Whole V2 payload 20.9 ms -> 9.2 ms,
16,563 -> 1,427 buffers per call. Both are per-campaign costs (not platform-wide), and the publisher runs at most once per
90 s per campaign, so this is a nice-to-have.

### R-SQL-4 (Low): index for participant progress
`gm_participant_progress` sums `impact_ledger` for one participant by scanning the whole run's impact rows:
```sql
CREATE INDEX IF NOT EXISTS gm_impact_ledger_run_profile_idx ON public.impact_ledger(run_id, profile_id);
```
The progress query itself 0.35 -> 0.12 ms, 179 -> 134 buffers (EXPLAIN ANALYZE). Small now, but without it the cost grows with
the campaign's size on the most frequent participant read.

### R-SQL-5 (Medium): index so the participants list reads one campaign, not the platform
`gm_admin_list_participants` sums points per listed participant with `score_ledger WHERE campaign_id=$c AND profile_id=pp.id`.
No index starts with `profile_id`, so each row walks `idx_score_run (run_id, profile_id)` across all runs of the platform.
```sql
CREATE INDEX IF NOT EXISTS gm_score_ledger_profile_idx ON public.score_ledger(profile_id);
```
At 100 campaigns / 12,000 participants: 27.4 -> 3.5 ms, 16,453 -> 2,453 buffers; name search 13.5 -> 2.2 ms; one group
8.5 -> 2.1 ms. Size 1.4 MB at 155k ledger rows. Also covers the staging advisor's unindexed FK
`score_ledger_profile_id_fkey`. (Tried `(campaign_id, profile_id) INCLUDE (amount)`: a bit faster, 6x bigger; not worth it
on Free.)

### Suggested `*_pg17.sql` checks for the candidate
- R-SQL-1: two sessions approving overlapping id lists in opposite order both finish without `RETRY` (dblink not
  available on Supabase, so at least assert the pre-lock statements exist and the batch result is unchanged).
- R-SQL-2/3: function output equal to the pre-candidate output for a seeded campaign (compare `md5(...::text)`, feed and
  `generated_at` aside).
- R-SQL-4/5: indexes exist.
