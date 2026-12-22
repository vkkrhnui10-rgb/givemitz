-- Behaviour test for R86 (who sees names in the raffle ticket tables; applied on staging). Run after the full chain. Prints PASS.
-- Positive: a guide with 'review' and a manager tied to a group see their group with names; the owner's search finds a
--   name; with 201 participants the table shows 200 rows and counts all 201.
-- (A group staff row cannot hold 'coach': gm_s45_permissions_valid refuses it, so R86's 'coach' branch for group staff is unreachable.)
-- Refused: staff whose row is no longer active (Forbidden); a guide with a group but only 'read' gets totals with no names; a run of
--   another campaign (Forbidden); a search of 41 characters.
-- Boundary: a search of exactly 40 characters is accepted; '%' and '_' are searched as letters, not wildcards; a read-only viewer's
--   search is ignored (totals stay for the whole campaign, so a name cannot be guessed by counting); the daily table counts one day.
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO auth.users(id,email) VALUES ('00000000-0000-0000-0000-00000086b0a1','owner86b@test'),('00000000-0000-0000-0000-00000086b0a2','coach86b@test'),
 ('00000000-0000-0000-0000-00000086b0a3','gone86b@test'),('00000000-0000-0000-0000-00000086b0a4','grpmgr86b@test'),('00000000-0000-0000-0000-00000086b0a5','reader86b@test'),
 ('00000000-0000-0000-0000-00000086b0a6','viewer86b@test');
INSERT INTO public.organizations(id,owner_id,display_name) VALUES ('00000000-0000-0000-0000-00000086b0b1','00000000-0000-0000-0000-00000086b0a1','ארגון 86ב');
INSERT INTO public.campaigns(id,organization_id,slug,name,org_kind,status) VALUES
 ('00000000-0000-0000-0000-00000086b0c1','00000000-0000-0000-0000-00000086b0b1','test-r86b','בדיקה 86ב','school','FREE_ACTIVE'),
 ('00000000-0000-0000-0000-00000086b0c2','00000000-0000-0000-0000-00000086b0b1','test-r86b2','בדיקה 86ב 2','school','DRAFT');
INSERT INTO public.campaign_groups(id,campaign_id,name) VALUES ('00000000-0000-0000-0000-00000086b0f1','00000000-0000-0000-0000-00000086b0c1','א1'),('00000000-0000-0000-0000-00000086b0f2','00000000-0000-0000-0000-00000086b0c1','ב2');
INSERT INTO public.campaign_runs(id,campaign_id,mode,ends_at,participant_limit) VALUES
 ('00000000-0000-0000-0000-00000086b0d1','00000000-0000-0000-0000-00000086b0c1','TRIAL',now()+interval '30 days',1000),
 ('00000000-0000-0000-0000-00000086b0d2','00000000-0000-0000-0000-00000086b0c2','TRIAL',now()+interval '30 days',10);
-- 201 participants: 1 in group א1 with a name holding % and _, 200 in group ב2
INSERT INTO public.participant_profiles(id,campaign_id,alias,group_id) VALUES
 ('00000000-0000-0000-0000-00000086b0e1','00000000-0000-0000-0000-00000086b0c1','נועה_100%','00000000-0000-0000-0000-00000086b0f1');
INSERT INTO public.participant_profiles(id,campaign_id,alias,group_id)
 SELECT gen_random_uuid(),'00000000-0000-0000-0000-00000086b0c1','ילד'||i,'00000000-0000-0000-0000-00000086b0f2' FROM generate_series(1,200) i;
INSERT INTO public.participations(run_id,profile_id,campaign_id) SELECT '00000000-0000-0000-0000-00000086b0d1',id,campaign_id FROM public.participant_profiles WHERE campaign_id='00000000-0000-0000-0000-00000086b0c1';
INSERT INTO public.gm_daily_surprise_claims(campaign_id,run_id,profile_id,campaign_day,award_kind,amount)
 SELECT campaign_id,'00000000-0000-0000-0000-00000086b0d1',id,current_date,'BONUS_TICKET',1 FROM public.participant_profiles WHERE campaign_id='00000000-0000-0000-0000-00000086b0c1';
INSERT INTO public.gm_daily_surprise_claims(campaign_id,run_id,profile_id,campaign_day,award_kind,amount)
 VALUES ('00000000-0000-0000-0000-00000086b0c1','00000000-0000-0000-0000-00000086b0d1','00000000-0000-0000-0000-00000086b0e1',current_date-1,'BONUS_TICKET',1);
INSERT INTO public.gm_campaign_staff(campaign_id,user_id,role,group_id,permissions,active) VALUES
 ('00000000-0000-0000-0000-00000086b0c1','00000000-0000-0000-0000-00000086b0a2','guide','00000000-0000-0000-0000-00000086b0f1',ARRAY['read','review'],true),
 ('00000000-0000-0000-0000-00000086b0c1','00000000-0000-0000-0000-00000086b0a3','manager',NULL,ARRAY['read','review'],false),
 ('00000000-0000-0000-0000-00000086b0c1','00000000-0000-0000-0000-00000086b0a4','manager','00000000-0000-0000-0000-00000086b0f1',ARRAY['read','review'],true),
 ('00000000-0000-0000-0000-00000086b0c1','00000000-0000-0000-0000-00000086b0a5','guide','00000000-0000-0000-0000-00000086b0f1',ARRAY['read'],true),
 ('00000000-0000-0000-0000-00000086b0c1','00000000-0000-0000-0000-00000086b0a6','viewer',NULL,ARRAY['read'],true);
DO $t$ DECLARE O uuid:='00000000-0000-0000-0000-00000086b0a1'; C uuid:='00000000-0000-0000-0000-00000086b0c1'; R uuid:='00000000-0000-0000-0000-00000086b0d1';
 j jsonb; ok boolean;
BEGIN
 -- positive: guide and group manager see their group, with names
 FOREACH j IN ARRAY ARRAY[public.gm_r78_ticket_table('00000000-0000-0000-0000-00000086b0a2',C,R,NULL),public.gm_r78_ticket_table('00000000-0000-0000-0000-00000086b0a4',C,R,NULL)] LOOP
  IF j->>'scope'<>'group' OR (j->>'people')::int<>1 OR j->'rows'->0->>'name'<>'נועה_100%' THEN RAISE EXCEPTION 'R86 behaviour: group view: %',left(j::text,300); END IF;
 END LOOP;
 -- positive: 201 people, 200 rows, all counted
 j:=public.gm_r78_ticket_table(O,C,R,NULL);
 IF (j->>'people')::int<>201 OR jsonb_array_length(j->'rows')<>200 OR (j->>'tickets')::int<202 THEN RAISE EXCEPTION 'R86 behaviour: 201 people: people=% rows=% tickets=%',j->>'people',jsonb_array_length(j->'rows'),j->>'tickets'; END IF;
 -- positive and boundary: '%' and '_' are letters; '%' alone finds nobody, 'נועה_' finds Noa, 'ילד_' finds nobody
 IF (public.gm_r78_ticket_table(O,C,R,'%')->>'people')::int<>0 THEN RAISE EXCEPTION 'R86 behaviour: %% worked as a wildcard'; END IF;
 IF (public.gm_r78_ticket_table(O,C,R,'נועה_')->>'people')::int<>1 THEN RAISE EXCEPTION 'R86 behaviour: search with _ failed'; END IF;
 IF (public.gm_r78_ticket_table(O,C,R,'ילד_')->>'people')::int<>0 THEN RAISE EXCEPTION 'R86 behaviour: _ worked as a wildcard'; END IF;
 IF (public.gm_r78_ticket_table(O,C,R,'ילד1')->>'people')::int<>111 THEN RAISE EXCEPTION 'R86 behaviour: prefix search: %',public.gm_r78_ticket_table(O,C,R,'ילד1')->>'people'; END IF;
 -- boundary: 40 characters accepted, 41 refused
 PERFORM public.gm_r78_ticket_table(O,C,R,repeat('א',40));
 ok:=false; BEGIN PERFORM public.gm_r78_ticket_table(O,C,R,repeat('א',41)); EXCEPTION WHEN invalid_parameter_value THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'R86 behaviour: a 41-character search was accepted'; END IF;
 -- refused: inactive staff
 ok:=false; BEGIN PERFORM public.gm_r78_ticket_table('00000000-0000-0000-0000-00000086b0a3',C,R,NULL); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'R86 behaviour: inactive staff read the table'; END IF;
 ok:=false; BEGIN PERFORM public.gm_r75_ticket_table('00000000-0000-0000-0000-00000086b0a3',C,R,NULL); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'R86 behaviour: inactive staff read the daily table'; END IF;
 -- refused: a guide with only 'read' gets the summary
 j:=public.gm_r78_ticket_table('00000000-0000-0000-0000-00000086b0a5',C,R,NULL);
 IF j->>'scope'<>'summary' OR j->'rows'<>'[]'::jsonb THEN RAISE EXCEPTION 'R86 behaviour: read-only guide: %',left(j::text,200); END IF;
 -- refused: a run of another campaign
 ok:=false; BEGIN PERFORM public.gm_r78_ticket_table(O,C,'00000000-0000-0000-0000-00000086b0d2',NULL); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'R86 behaviour: a run of another campaign was read'; END IF;
 -- boundary: the viewer's search is ignored, so counting cannot reveal a name
 j:=public.gm_r78_ticket_table('00000000-0000-0000-0000-00000086b0a6',C,R,'נועה');
 IF j->>'scope'<>'summary' OR (j->>'people')::int<>201 OR j->'rows'<>'[]'::jsonb THEN RAISE EXCEPTION 'R86 behaviour: viewer search narrowed the totals: %',left(j::text,200); END IF;
 -- boundary: the daily table counts one day (Noa has a ticket yesterday too)
 j:=public.gm_r75_ticket_table('00000000-0000-0000-0000-00000086b0a2',C,R,current_date);
 IF (j->>'tickets')::int<>1 THEN RAISE EXCEPTION 'R86 behaviour: one day: %',j; END IF;
 j:=public.gm_r75_ticket_table('00000000-0000-0000-0000-00000086b0a2',C,R,NULL);
 IF (j->>'tickets')::int<>2 OR j->>'scope'<>'group' THEN RAISE EXCEPTION 'R86 behaviour: all days: %',j; END IF;
 RAISE NOTICE 'R86 behaviour PASS';
END $t$;
ROLLBACK;
