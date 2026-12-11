-- W1 round 2, R55 identity proof: seed for a DISPOSABLE PG16 database only (never staging). Not a candidate.
-- 6 campaigns that cover every branch the R55 functions read: name privacy full/initials/hidden, groups and no groups,
-- 3 missions, approved/rejected/pending reports, manual adjustments, archived participants, a "revoked" approved
-- report (ledger row kept, report no longer APPROVED), ties on created_at, and campaign 6 where the 200 newest ledger
-- rows belong to archived participants (forces the v2 feed fallback). Ledger times are back-dated (> 2 min old) so the
-- 120 s feed delay never moves between the before and after runs.
\set ON_ERROR_STOP on
ALTER TABLE public.campaign_runs DROP CONSTRAINT IF EXISTS gm_free_entitlement_bounds; -- load-only: more than 10 participants on a free run
INSERT INTO auth.users(id,email,email_confirmed_at) SELECT ('e5500000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,'r55-'||i||'@example.invalid',now() FROM generate_series(1,12) i;
SELECT setseed(0.55);
CREATE FUNCTION pg_temp.seed(i int, privacy text, ngroups int, nprof int) RETURNS void LANGUAGE plpgsql AS $$
DECLARE o uuid:=('e5500000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid; c uuid; r uuid; ms uuid[]; g uuid[]; p uuid; k int; j int; s uuid[]; tok text; gj text:='';
BEGIN
 IF ngroups>0 THEN SELECT string_agg(format('{"name":"ק%s","color":"%s"}',x,(ARRAY['spark','sky','sun','coral'])[1+x%4]),',') INTO gj FROM generate_series(1,ngroups) x; END IF;
 c:=public.gm_create_campaign_s39(o,format('{"name":"R55 %s","org_kind":"youth","competition":"%s","duration_hours":72,"start_mode":"now","groups":[%s],"tasks":[{"kind":"custom","title":"משימה א","points":3,"repeat":"unlimited"},{"kind":"custom","title":"משימה ב","points":5,"repeat":"unlimited"},{"kind":"custom","title":"משימה ג","points":7,"repeat":"unlimited"}]}',i,CASE WHEN ngroups>0 THEN 'group' ELSE 'none' END,gj)::jsonb);
 r:=(public.gm_activate_free(o,c)->>'run_id')::uuid;
 UPDATE public.campaign_runs SET participant_limit=1000 WHERE id=r;
 UPDATE public.campaigns SET name_privacy=privacy WHERE id=c;
 INSERT INTO public.gm_campaign_modules(campaign_id,overrides,updated_by) VALUES (c,'{"approved_activity_feed":true,"individual_leaderboard":true,"private_progress":true}',o)
  ON CONFLICT (campaign_id) DO UPDATE SET overrides=excluded.overrides;
 SELECT array_agg(id ORDER BY created_at,id) INTO ms FROM public.missions WHERE campaign_id=c;
 SELECT array_agg(id ORDER BY created_at,id) INTO g FROM public.campaign_groups WHERE campaign_id=c;
 FOR k IN 1..nprof LOOP
  tok:=md5('t'||i||':'||k)||md5(k||':t'||i);
  p:=(public.gm_enroll_idempotent(c,r,'משתתף '||k,CASE WHEN ngroups>0 THEN g[1+(k%ngroups)] END,md5('rq'||i||':'||k)||md5('rq2'||i||':'||k),tok,md5('rc'||i||':'||k)||md5('rc2'||i||':'||k))->>'profile_id')::uuid;
  FOR j IN 1..(1+floor(random()*6))::int LOOP PERFORM public.gm_submit(c,r,ms[1+floor(random()*3)::int],p,tok,gen_random_uuid(),q,jsonb_build_object('quantity',q)) FROM (SELECT (1+floor(random()*3))::int q) z; END LOOP;
 END LOOP;
 -- 70% approved (batches of 20), 10% rejected, rest pending.
 SELECT array_agg(id ORDER BY random()) INTO s FROM public.submissions WHERE campaign_id=c AND status='PENDING';
 FOR k IN 0..(floor(array_length(s,1)*0.7)::int-1)/20 LOOP PERFORM public.gm_approve_batch(o,s[k*20+1:least(k*20+20,floor(array_length(s,1)*0.7)::int)]); END LOOP;
 FOR k IN floor(array_length(s,1)*0.7)::int+1..floor(array_length(s,1)*0.8)::int LOOP PERFORM public.gm_reject_submission(o,s[k],'QA reject'); END LOOP;
 -- Manual adjustments (not in any feed, counted in points).
 FOR k IN 1..3 LOOP
  SELECT pp.id INTO p FROM public.participant_profiles pp WHERE pp.campaign_id=c ORDER BY pp.created_at,pp.id OFFSET k LIMIT 1;
  PERFORM public.gm_adjust_score(o,c,r,p,gen_random_uuid(),(k*3)::bigint,'R55 QA');
 END LOOP;
END $$;
SELECT pg_temp.seed(1,'full',4,60), pg_temp.seed(2,'initials',4,60), pg_temp.seed(3,'hidden',4,60),
       pg_temp.seed(4,'full',0,60), pg_temp.seed(5,'initials',12,90), pg_temp.seed(6,'full',2,140);
-- Back-date the append-only ledgers (disposable DB only): spread over the last 10 hours with ties (3 rows per instant).
SET session_replication_role=replica; -- disposable DB only: lets the back-dating pass the append-only triggers
UPDATE public.score_ledger l SET created_at=now()-interval '10 minutes'-((x.rn/3)*interval '17 seconds')
 FROM (SELECT id,row_number() OVER (PARTITION BY run_id ORDER BY random()) rn FROM public.score_ledger) x WHERE x.id=l.id;
UPDATE public.impact_ledger i SET created_at=l.created_at FROM public.score_ledger l WHERE l.submission_id=i.submission_id;
UPDATE public.gm_score_adjustments SET created_at=now()-interval '5 minutes';
-- Campaign 6: the ~250 newest ledger rows belong to participants that are then archived (forces the v2 fallback).
WITH c6 AS (SELECT c.id FROM public.campaigns c JOIN public.organizations o ON o.id=c.organization_id WHERE o.owner_id='e5500000-0000-4000-8000-000000000006'),
 arch AS (SELECT pp.id FROM public.participant_profiles pp JOIN c6 ON pp.campaign_id=c6.id ORDER BY pp.id LIMIT 100)
UPDATE public.score_ledger l SET created_at=now()-interval '3 minutes'-(random()*interval '60 seconds') FROM arch WHERE l.profile_id=arch.id;
UPDATE public.participant_profiles SET archived_at=now() WHERE id IN (SELECT pp.id FROM public.participant_profiles pp JOIN public.campaigns c ON c.id=pp.campaign_id JOIN public.organizations o ON o.id=c.organization_id WHERE o.owner_id='e5500000-0000-4000-8000-000000000006' ORDER BY pp.id LIMIT 100);
-- Every campaign: archive 4 participants; one approved report "revoked" (status changed, ledger row kept).
UPDATE public.participant_profiles SET archived_at=now() WHERE id IN (SELECT DISTINCT ON (campaign_id) id FROM public.participant_profiles WHERE archived_at IS NULL ORDER BY campaign_id,id DESC)
 OR id IN (SELECT pp.id FROM public.participant_profiles pp WHERE pp.archived_at IS NULL AND right(pp.alias,1)='7');
UPDATE public.submissions SET status='REJECTED' WHERE id IN (SELECT DISTINCT ON (l.campaign_id) l.submission_id FROM public.score_ledger l ORDER BY l.campaign_id,l.created_at DESC,l.id DESC);
RESET session_replication_role;
-- A group-scoped team member (read + review) on campaign 1 and campaign 5.
INSERT INTO public.gm_campaign_staff(campaign_id,user_id,role,group_id,permissions)
SELECT c.id,('e5500000-0000-4000-8000-0000000000'||(10+n))::uuid,'guide',(SELECT id FROM public.campaign_groups g WHERE g.campaign_id=c.id ORDER BY created_at,id LIMIT 1),ARRAY['read','review']
FROM (VALUES (1,1),(5,2)) v(i,n) JOIN public.organizations o ON o.owner_id=('e5500000-0000-4000-8000-'||lpad(v.i::text,12,'0'))::uuid JOIN public.campaigns c ON c.organization_id=o.id;
VACUUM ANALYZE;
SELECT 'seeded campaigns='||(SELECT count(*) FROM public.campaigns)||' profiles='||(SELECT count(*) FROM public.participant_profiles)||' archived='||(SELECT count(*) FROM public.participant_profiles WHERE archived_at IS NOT NULL)
 ||' submissions='||(SELECT count(*) FROM public.submissions)||' approved='||(SELECT count(*) FROM public.submissions WHERE status='APPROVED')||' pending='||(SELECT count(*) FROM public.submissions WHERE status='PENDING')
 ||' ledger='||(SELECT count(*) FROM public.score_ledger)||' adjustments='||(SELECT count(*) FROM public.gm_score_adjustments) AS seed;
