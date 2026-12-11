-- R55 (scale: approval lock order, team dashboard campaign key, snapshot feeds read the newest rows, two indexes).
-- DISPOSABLE PG ONLY, after all base migrations and candidates through R55. Rolled back.
-- Feed fixtures: ledger rows with past times are inserted directly (the feed hides rows newer than 120 s, and every row
-- made inside one transaction has the same "now"). Only inside this transaction; nothing else is moved.
-- Concurrency (two reviewers, opposite order) is measured with pgbench in evidence/unified/w1b_r55_load.txt; here the
-- lock statements are asserted and the batch result is checked to be unchanged.
\set ON_ERROR_STOP on
BEGIN;
DO $static$ DECLARE b text:=pg_get_functiondef('public.gm_approve_batch(uuid,uuid[])'::regprocedure); BEGIN
 IF b NOT LIKE '%from public.submissions s where s.id=any(p_submission_ids) order by s.id for update%'
  OR b NOT LIKE '%order by p.id for update%' OR position('order by s.id for update' in b)>position('order by p.id for update' in b) THEN RAISE EXCEPTION 'approve lock order'; END IF;
 IF pg_get_indexdef('public.gm_score_ledger_profile_idx'::regclass) NOT LIKE '%ON public.score_ledger USING btree (profile_id)'
  OR pg_get_indexdef('public.gm_impact_ledger_run_profile_idx'::regclass) NOT LIKE '%ON public.impact_ledger USING btree (run_id, profile_id)' THEN RAISE EXCEPTION 'indexes'; END IF;
 IF EXISTS(SELECT 1 FROM unnest(ARRAY['public.gm_approve_batch(uuid,uuid[])','public.gm_s45_team_dashboard(uuid,uuid)','public.gm_public_snapshot_payload(uuid)','public.gm_public_snapshot_payload_v2(uuid)']) f, unnest(ARRAY['anon','authenticated']) r
   WHERE has_function_privilege(r,f,'EXECUTE')) THEN RAISE EXCEPTION 'grants widened'; END IF;
END $static$;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('c5500000-0000-4000-8000-000000000001','r55owner@example.invalid',now()),
 ('c5500000-0000-4000-8000-000000000002','r55guide@example.invalid',now());
SET LOCAL ROLE service_role;
DO $qa$ DECLARE o uuid:='c5500000-0000-4000-8000-000000000001'; gu uuid:='c5500000-0000-4000-8000-000000000002';
 c uuid; r uuid; g uuid[]; ms uuid[]; p uuid; k int; j int; tok text; s uuid[]; res jsonb; d jsonb; n bigint;
BEGIN
 c:=public.gm_create_campaign_s39(o,'{"name":"R55 QA","org_kind":"youth","competition":"group","duration_hours":72,"start_mode":"now","groups":[{"name":"א","color":"spark"},{"name":"ב","color":"sky"}],"tasks":[{"kind":"custom","title":"A","points":3,"repeat":"unlimited"},{"kind":"custom","title":"B","points":5,"repeat":"unlimited"},{"kind":"custom","title":"C","points":7,"repeat":"unlimited"}]}');
 r:=(public.gm_activate_free(o,c)->>'run_id')::uuid;
 SELECT array_agg(id ORDER BY created_at,id) INTO ms FROM public.missions WHERE campaign_id=c;
 SELECT array_agg(id ORDER BY created_at,id) INTO g FROM public.campaign_groups WHERE campaign_id=c;
 PERFORM public.gm_set_campaign_modules(o,c,'{"approved_activity_feed":true,"individual_leaderboard":true}');
 INSERT INTO public.gm_campaign_staff(campaign_id,user_id,role,group_id,permissions) VALUES (c,gu,'guide',g[2],ARRAY['read','review']);
 -- 10 participants (the free limit): 1-5 send 45 reports each (feed fixtures), 6-10 send 6 each.
 FOR k IN 1..10 LOOP
  tok:=md5('r55t'||k)||md5(k||'r55t');
  p:=(public.gm_enroll_idempotent(c,r,'משתתף '||k,g[1+(k%2)],md5('r55q'||k)||md5(k||'r55q'),tok,md5('r55c'||k)||md5(k||'r55c'))->>'profile_id')::uuid;
  FOR j IN 1..CASE WHEN k<=5 THEN 45 ELSE 6 END LOOP PERFORM public.gm_submit(c,r,ms[1+(j+k)%3],p,tok,gen_random_uuid(),1,'{"quantity":1}'); END LOOP;
 END LOOP;
 -- L1: batch result unchanged: reverse order, a duplicate, an unknown id; then the guide (group 2 only).
 SELECT array_agg(id ORDER BY id DESC) INTO s FROM (SELECT su.id FROM public.submissions su JOIN public.participant_profiles pp ON pp.id=su.profile_id WHERE su.campaign_id=c AND pp.alias IN ('משתתף 6','משתתף 7') ORDER BY su.id LIMIT 6) x;
 res:=public.gm_approve_batch(o,s||s[1]||'00000000-0000-4000-8000-000000000000'::uuid);
 IF jsonb_array_length(res)<>8 OR (SELECT count(*) FROM jsonb_array_elements(res) e WHERE e->>'status'='APPROVED')<>6
  OR res->6->>'status'<>'ALREADY_APPROVED' OR res->7->>'status'<>'REJECTED' OR res->0->>'submission_id'<>s[1]::text THEN RAISE EXCEPTION 'owner batch: %',res; END IF;
 SELECT array_agg(su.id ORDER BY su.id) INTO s FROM public.submissions su WHERE su.campaign_id=c AND su.status='PENDING' AND su.profile_id IN (SELECT id FROM public.participant_profiles WHERE alias IN ('משתתף 8','משתתף 9'));
 res:=public.gm_approve_batch(gu,s);
 IF (SELECT count(*) FROM jsonb_array_elements(res) e JOIN public.submissions su ON su.id=(e->>'submission_id')::uuid JOIN public.participant_profiles pp ON pp.id=su.profile_id
     WHERE (e->>'status'='APPROVED')<>(pp.group_id=g[2]))<>0 OR jsonb_array_length(res)<>12 THEN RAISE EXCEPTION 'guide batch: %',res; END IF;
 -- L2: team dashboard counts equal the direct counts, owner (all) and guide (group 2).
 FOR k IN 1..2 LOOP
  d:=public.gm_s45_team_dashboard(CASE k WHEN 1 THEN o ELSE gu END,c);
  IF (d->>'participants')::bigint<>(SELECT count(*) FROM public.participations a JOIN public.participant_profiles pp ON pp.id=a.profile_id WHERE a.run_id=r AND (k=1 OR pp.group_id=g[2]))
   OR (d->>'pending')::bigint<>(SELECT count(*) FROM public.submissions su JOIN public.participant_profiles pp ON pp.id=su.profile_id WHERE su.run_id=r AND su.status='PENDING' AND (k=1 OR pp.group_id=g[2]))
   OR (d->>'points')::bigint<>(SELECT coalesce(sum(amount),0) FROM public.gm_effective_score_ledger WHERE run_id=r AND (k=1 OR group_id=g[2])) THEN RAISE EXCEPTION 'dashboard %: %',k,d; END IF;
 END LOOP;
 IF (public.gm_s45_team_dashboard(o,c)->>'participants')::int<>10 THEN RAISE EXCEPTION 'dashboard total'; END IF;
 PERFORM set_config('r55.c',c::text,true); PERFORM set_config('r55.r',r::text,true);
END $qa$;
RESET ROLE;
-- Feed fixtures (this transaction only): names shown; every still-pending report becomes an approved ledger row with a past time.
-- Participants 1-5 get the 225 newest rows (3 rows per instant), 6-10 older ones (2 per instant).
DO $fix$ DECLARE c uuid:=current_setting('r55.c')::uuid; r uuid:=current_setting('r55.r')::uuid; BEGIN
 UPDATE public.submissions SET status='APPROVED',decided_at=now() WHERE campaign_id=c AND status='PENDING';
 INSERT INTO public.score_ledger(submission_id,campaign_id,run_id,profile_id,amount,created_at)
 SELECT su.id,su.campaign_id,su.run_id,su.profile_id,(su.rules_snapshot->>'points_per_step')::bigint,
  CASE WHEN pp.alias IN ('משתתף 1','משתתף 2','משתתף 3','משתתף 4','משתתף 5') THEN now()-interval '3 minutes'-((row_number() OVER (PARTITION BY pp.alias IN ('משתתף 1','משתתף 2','משתתף 3','משתתף 4','משתתף 5') ORDER BY su.id)/3)*interval '1 second')
   ELSE now()-interval '1 hour'-((row_number() OVER (PARTITION BY pp.alias IN ('משתתף 1','משתתף 2','משתתף 3','משתתף 4','משתתף 5') ORDER BY su.id)/2)*interval '13 seconds') END
 FROM public.submissions su JOIN public.participant_profiles pp ON pp.id=su.profile_id
 WHERE su.campaign_id=c AND su.status='APPROVED' AND NOT EXISTS(SELECT 1 FROM public.score_ledger l WHERE l.submission_id=su.id);
 UPDATE public.campaigns SET name_privacy='full' WHERE id=c; -- names in the v2 feed (default is hidden)
 UPDATE public.participant_profiles SET archived_at=now() WHERE campaign_id=c AND alias IN ('משתתף 1','משתתף 2','משתתף 3','משתתף 4','משתתף 5');
END $fix$;
SET LOCAL ROLE service_role;
-- L4: both feeds equal the reference (the unbounded statement, newest first, id breaking ties), on the fallback path
-- (the 225 newest rows belong to archived participants) and on the bounded path (after they are restored).
DO $feed$ DECLARE c uuid:=current_setting('r55.c')::uuid; r uuid:=current_setting('r55.r')::uuid; ref2 jsonb; ref1 jsonb; snap jsonb; pass int;
BEGIN
 FOR pass IN 1..2 LOOP
  IF pass=2 THEN UPDATE public.participant_profiles SET archived_at=NULL WHERE campaign_id=c; END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object('mission',m.title,'points',l.amount,'group_id',l.group_id,'minute',date_trunc('minute',l.created_at),'name',pp.alias) ORDER BY l.created_at DESC,l.id DESC),'[]') INTO ref2 FROM (
   SELECT l.* FROM public.score_ledger l JOIN public.submissions su ON su.id=l.submission_id AND su.status='APPROVED' JOIN public.participant_profiles pp ON pp.id=l.profile_id AND pp.archived_at IS NULL
   WHERE l.run_id=r AND l.created_at<=clock_timestamp()-interval '120 seconds' ORDER BY l.created_at DESC,l.id DESC LIMIT 12) l
   JOIN public.submissions su ON su.id=l.submission_id JOIN public.missions m ON m.id=su.mission_id JOIN public.participant_profiles pp ON pp.id=l.profile_id;
  SELECT coalesce(jsonb_agg(jsonb_build_object('kind','approved_task','minute',date_trunc('minute',l.created_at),'mission',m.title) ORDER BY l.created_at DESC,l.id DESC),'[]') INTO ref1 FROM (
   SELECT l.* FROM public.score_ledger l WHERE l.run_id=r AND l.created_at<=clock_timestamp()-interval '120 seconds' ORDER BY l.created_at DESC,l.id DESC LIMIT 6) l
   JOIN public.submissions su ON su.id=l.submission_id JOIN public.missions m ON m.id=su.mission_id;
  snap:=public.gm_public_snapshot_payload_v2(c);
  IF jsonb_array_length(ref2)<>12 OR snap->'feed'<>ref2 THEN RAISE EXCEPTION 'v2 feed pass %: % vs %',pass,snap->'feed',ref2; END IF;
  IF jsonb_array_length(ref1)<>6 OR public.gm_public_snapshot_payload(c)->'feed'<>ref1 THEN RAISE EXCEPTION 'v1 feed pass %',pass; END IF;
  -- pass 1 is the fallback: none of the 200 newest rows is publishable
  IF pass=1 AND EXISTS(SELECT 1 FROM (SELECT l.* FROM public.score_ledger l WHERE l.run_id=r AND l.created_at<=clock_timestamp()-interval '120 seconds' ORDER BY l.created_at DESC,l.id DESC LIMIT 200) l
     JOIN public.participant_profiles pp ON pp.id=l.profile_id AND pp.archived_at IS NULL) THEN RAISE EXCEPTION 'fixture does not force the fallback'; END IF;
 END LOOP;
END $feed$;
RESET ROLE;
SELECT 'R55_DB_QA_PASS' AS result;
ROLLBACK;
