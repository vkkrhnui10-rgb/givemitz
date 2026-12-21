-- Disposable-PG acceptance for R86 (M5: who sees names in the raffle ticket tables). Run after the full chain. Prints PASS.
-- Attacks that must fail: a read-only viewer reads every child's name and tickets; a guide of one class reads other classes.
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO auth.users(id,email) VALUES ('00000000-0000-0000-0000-0000000086a1','owner86@test'),('00000000-0000-0000-0000-0000000086a2','guideA86@test'),
 ('00000000-0000-0000-0000-0000000086a3','viewer86@test'),('00000000-0000-0000-0000-0000000086a4','comgr86@test'),('00000000-0000-0000-0000-0000000086a5','stranger86@test'),
 ('00000000-0000-0000-0000-0000000086a6','mgrReadOnly86@test');
INSERT INTO public.organizations(id,owner_id,display_name) VALUES ('00000000-0000-0000-0000-0000000086b1','00000000-0000-0000-0000-0000000086a1','ארגון 86');
INSERT INTO public.campaigns(id,organization_id,slug,name,org_kind,status) VALUES ('00000000-0000-0000-0000-0000000086c1','00000000-0000-0000-0000-0000000086b1','test-r86','בדיקה 86','school','FREE_ACTIVE');
INSERT INTO public.campaign_groups(id,campaign_id,name) VALUES ('00000000-0000-0000-0000-0000000086f1','00000000-0000-0000-0000-0000000086c1','א1'),('00000000-0000-0000-0000-0000000086f2','00000000-0000-0000-0000-0000000086c1','ב2');
INSERT INTO public.campaign_runs(id,campaign_id,mode,ends_at,participant_limit) VALUES ('00000000-0000-0000-0000-0000000086d1','00000000-0000-0000-0000-0000000086c1','TRIAL',now()+interval '30 days',100);
INSERT INTO public.participant_profiles(id,campaign_id,alias,group_id) VALUES
 ('00000000-0000-0000-0000-0000000086e1','00000000-0000-0000-0000-0000000086c1','נועה','00000000-0000-0000-0000-0000000086f1'),
 ('00000000-0000-0000-0000-0000000086e2','00000000-0000-0000-0000-0000000086c1','דוד','00000000-0000-0000-0000-0000000086f2');
INSERT INTO public.participations(run_id,profile_id,campaign_id) SELECT '00000000-0000-0000-0000-0000000086d1', id, campaign_id FROM public.participant_profiles WHERE campaign_id='00000000-0000-0000-0000-0000000086c1';
INSERT INTO public.gm_campaign_staff(campaign_id,user_id,role,group_id,permissions) VALUES
 ('00000000-0000-0000-0000-0000000086c1','00000000-0000-0000-0000-0000000086a2','guide','00000000-0000-0000-0000-0000000086f1',ARRAY['read','review']),
 ('00000000-0000-0000-0000-0000000086c1','00000000-0000-0000-0000-0000000086a3','viewer',NULL,ARRAY['read']),
 ('00000000-0000-0000-0000-0000000086c1','00000000-0000-0000-0000-0000000086a4','manager',NULL,ARRAY['read','review']),
 ('00000000-0000-0000-0000-0000000086c1','00000000-0000-0000-0000-0000000086a6','manager',NULL,ARRAY['read']);
INSERT INTO public.gm_daily_surprise_claims(campaign_id,run_id,profile_id,campaign_day,award_kind,amount) VALUES
 ('00000000-0000-0000-0000-0000000086c1','00000000-0000-0000-0000-0000000086d1','00000000-0000-0000-0000-0000000086e1',current_date,'BONUS_TICKET',1),
 ('00000000-0000-0000-0000-0000000086c1','00000000-0000-0000-0000-0000000086d1','00000000-0000-0000-0000-0000000086e2',current_date,'BONUS_TICKET',1);
COMMIT;

DO $t$
DECLARE C uuid:='00000000-0000-0000-0000-0000000086c1'; R uuid:='00000000-0000-0000-0000-0000000086d1';
 O uuid:='00000000-0000-0000-0000-0000000086a1'; G uuid:='00000000-0000-0000-0000-0000000086a2'; V uuid:='00000000-0000-0000-0000-0000000086a3';
 M uuid:='00000000-0000-0000-0000-0000000086a4'; X uuid:='00000000-0000-0000-0000-0000000086a5'; MR uuid:='00000000-0000-0000-0000-0000000086a6'; j jsonb; ok boolean;
BEGIN
 PERFORM public.gm_r78_grant(O,C,R,'00000000-0000-0000-0000-0000000086e2',7,'עזרה',gen_random_uuid());
 -- the owner and a co-manager with review: every name
 FOREACH X IN ARRAY ARRAY[O,M] LOOP
  j:=public.gm_r78_ticket_table(X,C,R,NULL);
  IF (j->>'people')::int<>2 OR jsonb_array_length(j->'rows')<>2 OR j->>'scope'<>'all' THEN RAISE EXCEPTION 'full table: %',j; END IF;
  j:=public.gm_r75_ticket_table(X,C,R,NULL);
  IF (j->>'people')::int<>2 OR jsonb_array_length(j->'rows')<>2 THEN RAISE EXCEPTION 'full r75 table: %',j; END IF;
 END LOOP;
 X:='00000000-0000-0000-0000-0000000086a5';
 -- attack 1: a read-only viewer (and a manager without review) read every name: now totals only, no names, and no name search
 FOREACH M IN ARRAY ARRAY[V,MR] LOOP
  j:=public.gm_r78_ticket_table(M,C,R,NULL);
  IF jsonb_array_length(j->'rows')<>0 OR (j->>'people')::int<>2 OR (j->>'tickets')::int<>9 OR j->>'scope'<>'summary' OR j::text LIKE '%נועה%' OR j::text LIKE '%דוד%' THEN RAISE EXCEPTION 'viewer sees names: %',j; END IF;
  j:=public.gm_r78_ticket_table(M,C,R,'נו');
  IF jsonb_array_length(j->'rows')<>0 OR (j->>'people')::int<>2 THEN RAISE EXCEPTION 'viewer searches names: %',j; END IF;
  j:=public.gm_r75_ticket_table(M,C,R,NULL);
  IF jsonb_array_length(j->'rows')<>0 OR (j->>'people')::int<>2 OR j::text LIKE '%נועה%' THEN RAISE EXCEPTION 'viewer sees r75 names: %',j; END IF;
 END LOOP;
 -- attack 2: a guide of class א1 read class ב2: now only their own group, names included
 j:=public.gm_r78_ticket_table(G,C,R,NULL);
 IF (j->>'people')::int<>1 OR jsonb_array_length(j->'rows')<>1 OR j->'rows'->0->>'name'<>'נועה' OR j::text LIKE '%דוד%' OR j->>'scope'<>'group' THEN RAISE EXCEPTION 'guide table: %',j; END IF;
 j:=public.gm_r75_ticket_table(G,C,R,current_date);
 IF (j->>'people')::int<>1 OR j::text LIKE '%דוד%' THEN RAISE EXCEPTION 'guide r75 table: %',j; END IF;
 -- not staff at all: refused, as before; bad input refused
 ok:=false; BEGIN PERFORM public.gm_r78_ticket_table(X,C,R,NULL); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'stranger read'; END IF;
 ok:=false; BEGIN PERFORM public.gm_r75_ticket_table(X,C,R,NULL); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'stranger read r75'; END IF;
 ok:=false; BEGIN PERFORM public.gm_r78_ticket_table(O,C,R,repeat('א',41)); EXCEPTION WHEN invalid_parameter_value THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'long query accepted'; END IF;
 ok:=false; BEGIN PERFORM public.gm_r78_ticket_table(O,C,gen_random_uuid(),NULL); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'other run read'; END IF;
 RAISE NOTICE 'R86 PASS';
END $t$;
