-- R67 scale evidence (DISPOSABLE PG ONLY, after all candidates through R67; rolled back). A city with 150 unit campaigns of
-- 150 different owners, 100 participants each (15,000), 20 reporters per unit approved through gm_submit + gm_approve
-- (3,000 approvals), plus 30 campaigns outside the city with the same activity (platform noise that must never be read).
-- Prints: fixture size, the plan of each hot statement (auto_explain: plans of the statements INSIDE the functions), timings.
\set ON_ERROR_STOP on
\timing on
BEGIN;
ALTER TABLE public.campaign_runs DROP CONSTRAINT gm_free_entitlement_bounds;
INSERT INTO auth.users(id,email,email_confirmed_at) SELECT ('c67e0000-0000-4000-8000-'||lpad(k::text,12,'0'))::uuid,'r67e'||k||'@example.invalid',now() FROM generate_series(0,180) k;
CREATE TEMP TABLE u67(k int PRIMARY KEY, owner uuid, c uuid, r uuid, m uuid, g uuid);
DO $fx$ DECLARE k int; o uuid; c uuid; r uuid; m uuid; g uuid; p uuid; i int; tok text; s uuid;
BEGIN
 FOR k IN 1..180 LOOP
  o:=('c67e0000-0000-4000-8000-'||lpad(k::text,12,'0'))::uuid;
  c:=public.gm_create_campaign_s39(o,jsonb_build_object('name','יחידה '||k,'org_kind','school','competition','group','duration_hours',72,'start_mode','now',
   'groups','[{"name":"א","color":"sky"},{"name":"ב","color":"sun"}]'::jsonb,'tasks','[{"kind":"custom","title":"קראתי","points":5,"repeat":"unlimited"}]'::jsonb));
  r:=(public.gm_activate_free(o,c)->>'run_id')::uuid;
  UPDATE public.campaign_runs SET participant_limit=1000 WHERE id=r;
  SELECT id INTO m FROM public.missions WHERE campaign_id=c LIMIT 1; SELECT id INTO g FROM public.campaign_groups WHERE campaign_id=c AND name='א';
  INSERT INTO u67 VALUES(k,o,c,r,m,g);
  -- 80 silent participants (direct rows), 20 reporters through the real path
  WITH pp AS (INSERT INTO public.participant_profiles(campaign_id,group_id,alias) SELECT c,g,'משתתף '||k||'-'||gs FROM generate_series(1,80) gs RETURNING id)
  INSERT INTO public.participations(run_id,profile_id,campaign_id) SELECT r,id,c FROM pp;
  FOR i IN 1..20 LOOP
   tok:=md5('e67'||k||'-'||i)||md5(i||'-'||k||'e67');
   p:=(public.gm_enroll_idempotent(c,r,'מדווח '||k||'-'||i,g,md5('q'||k||'-'||i)||md5('q2'||k||'-'||i),tok,md5('w'||k||'-'||i)||md5('w2'||k||'-'||i))->>'profile_id')::uuid;
   s:=public.gm_submit(c,r,m,p,tok,gen_random_uuid(),1,'{"quantity":1}'::jsonb);
   PERFORM public.gm_approve(o,s);
  END LOOP;
 END LOOP;
END $fx$;
-- the city and its 150 units (k 1..150), joined through the real two-step flow; 151..180 stay outside
DO $city$ DECLARE j jsonb; cid uuid; n int; tk text; city_o uuid:='c67e0000-0000-4000-8000-000000000000';
BEGIN
 j:=public.gm_r67_city_admin(city_o,'create',jsonb_build_object('name','מבצע עירוני גדול','city_name','עיר גדולה','mode','schools','starts_at',now()-interval '1 day','ends_at',now()+interval '30 days','goal_amount',10000));
 cid:=(j->'city'->>'id')::uuid; PERFORM set_config('r67.city',cid::text,false);
 FOR n IN 1..150 LOOP
  tk:=encode(extensions.digest('inv'||n,'sha256'),'hex');
  PERFORM public.gm_r67_city_admin(city_o,'invite',jsonb_build_object('city_id',cid,'token_hash',tk,'label','יחידה '||n,'kind','school'));
  PERFORM public.gm_r67_unit((SELECT owner FROM u67 x WHERE x.k=n),'join',jsonb_build_object('token_hash',tk,'campaign_id',(SELECT c FROM u67 x WHERE x.k=n),'consent',true,'consent_version','city-consent-v1'));
 END LOOP;
 PERFORM public.gm_r67_city_admin(city_o,'publish',jsonb_build_object('city_id',cid));
END $city$;
SELECT 'fixture' AS what,(SELECT count(*) FROM public.campaigns) campaigns,(SELECT count(*) FROM public.gm_r67_members WHERE status='active') units,
 (SELECT count(*) FROM public.participations) participations,(SELECT count(*) FROM public.score_ledger) ledger_rows,(SELECT count(*) FROM public.submissions) reports;
ANALYZE;
-- first fold: 5 recounts per fold (bounded); run folds until every unit is reconciled
SELECT 'first fold (5 recounts)' AS what,public.gm_r67_fold(current_setting('r67.city')::uuid) AS recounted;
DO $$ BEGIN WHILE EXISTS(SELECT 1 FROM public.gm_r67_counters WHERE needs_reconcile) LOOP PERFORM public.gm_r67_fold(current_setting('r67.city')::uuid); END LOOP; END $$;
SELECT 'counters vs direct' AS what,count(*) FILTER (WHERE k.approved=20 AND k.participants=100 AND k.points=100) AS exact,count(*) AS units FROM public.gm_r67_counters k;
-- steady state: 300 new approvals in members + 300 outside, then one fold (deltas only)
DO $$ DECLARE x record; p uuid; tok text; s uuid; i int; BEGIN
 FOR x IN SELECT * FROM u67 WHERE k%3=0 OR k>150 LOOP FOR i IN 1..5 LOOP
  tok:=md5('e67'||x.k||'-'||i)||md5(i||'-'||x.k||'e67');
  SELECT p2.id INTO p FROM public.participant_profiles p2 WHERE p2.campaign_id=x.c AND p2.alias='מדווח '||x.k||'-'||i;
  s:=public.gm_submit(x.c,x.r,x.m,p,tok,gen_random_uuid(),1,'{"quantity":1}'::jsonb); PERFORM public.gm_approve(x.owner,s);
 END LOOP; END LOOP; END $$;
SELECT 'deltas waiting' AS what,count(*) FROM public.gm_r67_deltas;
LOAD 'auto_explain';
SET auto_explain.log_min_duration=0; SET auto_explain.log_analyze=on; SET auto_explain.log_nested_statements=on; SET auto_explain.log_buffers=on;
SET auto_explain.log_format=text; SET client_min_messages=log;
-- (1) the probe every canonical write pays (a campaign OUTSIDE any city: one index probe, nothing else)
EXPLAIN (ANALYZE,BUFFERS,COSTS OFF) SELECT 1 FROM public.gm_r67_members m JOIN public.gm_r67_cities c ON c.id=m.city_id
 WHERE m.campaign_id=(SELECT c FROM u67 WHERE k=170) AND m.status='active' AND now()>=c.starts_at AND now()<c.ends_at;
-- (2) the scheduled claim
SET auto_explain.log_nested_statements=off;
EXPLAIN (ANALYZE,BUFFERS,COSTS OFF) SELECT * FROM public.gm_r67_claim_city_snapshots(10);
SET auto_explain.log_nested_statements=on;
-- (3) the fold of 150 units with 250 deltas (plans of the statements inside gm_r67_fold)
SELECT 'fold' AS what,public.gm_r67_fold(current_setting('r67.city')::uuid);
-- (4) the board / public snapshot payload of 150 units
SET auto_explain.log_nested_statements=off;
EXPLAIN (ANALYZE,BUFFERS,COSTS OFF) SELECT public.gm_r67_board(current_setting('r67.city')::uuid);
-- (5) a recount of ONE unit (run-scoped indexes only)
SET auto_explain.log_nested_statements=on;
UPDATE public.gm_r67_counters SET needs_reconcile=true WHERE campaign_id=(SELECT c FROM u67 WHERE k=3);
SELECT 'fold with one recount' AS what,public.gm_r67_fold(current_setting('r67.city')::uuid);
SET client_min_messages=notice; SET auto_explain.log_min_duration=-1;
SELECT 'after steady fold' AS what,count(*) FILTER (WHERE k.approved=CASE WHEN u.k%3=0 THEN 25 ELSE 20 END) AS exact,count(*) AS units
 FROM public.gm_r67_counters k JOIN u67 u ON u.c=k.campaign_id;
SELECT 'payload bytes' AS what,octet_length(public.gm_r67_board(current_setting('r67.city')::uuid)::text);
ROLLBACK;
