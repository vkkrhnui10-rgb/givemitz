-- W1 round 2, R55 identity proof: prints one md5 per (function, input) on the seeded DISPOSABLE database.
-- Run the same file before and after R55 (two copies of one seeded DB) and diff the outputs.
-- Each call is made 8 times on one connection; the 1st (custom plan) and the 8th (generic plan, what a pooled
-- connection uses) must be equal, and the line shows the 8th. generated_at is dropped (it is the call time).
\set ON_ERROR_STOP on
CREATE TEMP TABLE out(k text, v text);
CREATE FUNCTION pg_temp.rec(k text, q text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE first text; x text; n int;
BEGIN
 FOR n IN 1..8 LOOP EXECUTE q INTO x; IF n=1 THEN first:=x; END IF; END LOOP;
 IF first IS DISTINCT FROM x THEN RAISE EXCEPTION 'custom vs generic plan differ for %',k; END IF;
 INSERT INTO out VALUES (k,x);
END $$;
-- Prepared wrappers so plpgsql caches the plans like the Edge path does (one statement, same text, new values).
CREATE FUNCTION pg_temp.v1(c uuid) RETURNS jsonb LANGUAGE sql AS $$ SELECT public.gm_public_snapshot_payload(c)-'generated_at' $$;
CREATE FUNCTION pg_temp.v2(c uuid) RETURNS jsonb LANGUAGE sql AS $$ SELECT public.gm_public_snapshot_payload_v2(c)-'generated_at' $$;
DO $o$ DECLARE c record; s record; pr record; i int:=0;
BEGIN
 FOR c IN SELECT ca.id,o.owner_id,right(o.owner_id::text,2) n,(SELECT id FROM public.campaign_groups g WHERE g.campaign_id=ca.id ORDER BY created_at,id LIMIT 1) g
          FROM public.campaigns ca JOIN public.organizations o ON o.id=ca.organization_id ORDER BY o.owner_id LOOP
  PERFORM pg_temp.rec('c'||c.n||' snapshot_v1',format('SELECT (pg_temp.v1(%L))::text',c.id));
  PERFORM pg_temp.rec('c'||c.n||' snapshot_v1.feed',format('SELECT (pg_temp.v1(%L)->''feed'')::text',c.id));
  PERFORM pg_temp.rec('c'||c.n||' snapshot_v2',format('SELECT (pg_temp.v2(%L))::text',c.id));
  PERFORM pg_temp.rec('c'||c.n||' snapshot_v2.feed',format('SELECT (pg_temp.v2(%L)->''feed'')::text',c.id));
  PERFORM pg_temp.rec('c'||c.n||' team_dashboard.owner',format('SELECT public.gm_s45_team_dashboard(%L,%L)::text',c.owner_id,c.id));
  FOR s IN SELECT user_id FROM public.gm_campaign_staff WHERE campaign_id=c.id LOOP
   PERFORM pg_temp.rec('c'||c.n||' team_dashboard.guide',format('SELECT public.gm_s45_team_dashboard(%L,%L)::text',s.user_id,c.id));
  END LOOP;
  PERFORM pg_temp.rec('c'||c.n||' participants.all',format('SELECT public.gm_admin_list_participants(%L,%L,NULL,100,NULL,NULL)::text',c.owner_id,c.id));
  PERFORM pg_temp.rec('c'||c.n||' participants.search',format('SELECT public.gm_admin_list_participants(%L,%L,NULL,100,NULL,%L)::text',c.owner_id,c.id,'משתתף 1'));
  IF c.g IS NOT NULL THEN PERFORM pg_temp.rec('c'||c.n||' participants.group',format('SELECT public.gm_admin_list_participants(%L,%L,NULL,100,%L,NULL)::text',c.owner_id,c.id,c.g)); END IF;
  PERFORM pg_temp.rec('c'||c.n||' queue.pending',format('SELECT public.gm_admin_submission_queue(%L,%L,''PENDING'',NULL,NULL,50)::text',c.owner_id,c.id));
  FOR pr IN SELECT pa.run_id,pa.profile_id,k FROM public.participations pa JOIN public.participant_profiles pp ON pp.id=pa.profile_id
            CROSS JOIN LATERAL (SELECT substr(pp.alias,length('משתתף ')+1)::int k) kk WHERE pa.campaign_id=c.id AND pp.archived_at IS NULL ORDER BY pp.id LIMIT 8 LOOP
   PERFORM pg_temp.rec('c'||c.n||' progress.p'||pr.k,format('SELECT public.gm_participant_progress(%L,%L,%L)::text',pr.run_id,pr.profile_id,md5('t'||c.n::int||':'||pr.k)||md5(pr.k||':t'||c.n::int)));
  END LOOP;
 END LOOP;
END $o$;
SELECT k||'|'||md5(v)||'|'||CASE WHEN k LIKE '%feed' THEN 'items='||jsonb_array_length(v::jsonb) WHEN k LIKE '%participants%' THEN 'rows='||jsonb_array_length(v::jsonb->'participants') WHEN k LIKE '%team_dashboard%' THEN 'participants='||(v::jsonb->>'participants')||' pending='||(v::jsonb->>'pending')||' points='||(v::jsonb->>'points') WHEN k LIKE '%progress%' THEN 'score='||(v::jsonb->>'score')||' impact='||(v::jsonb->>'impact') ELSE 'bytes='||length(v) END FROM out ORDER BY k;
