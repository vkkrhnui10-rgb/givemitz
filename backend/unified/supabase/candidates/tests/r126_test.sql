-- R126: groups without a competition, the order of tasks, adding a group while running, certified results, the person's own group.
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('00000000-0000-0000-0000-00000000a261','owner126@test',now());
ALTER TABLE public.campaign_runs DROP CONSTRAINT gm_free_entitlement_bounds;
DO $t$
DECLARE O uuid:='00000000-0000-0000-0000-00000000a261'; c uuid; r uuid; g uuid; p uuid; q uuid; j jsonb; v integer; h text:=repeat('a',64); titles text;
BEGIN
 c:=public.gm_create_campaign_s39(O,'{"name":"R126 QA","org_kind":"community","competition":"none","duration_hours":72,"start_mode":"now","tasks":[{"kind":"custom","title":"One","points":10,"repeat":"daily"},{"kind":"custom","title":"Two","points":10,"repeat":"daily"},{"kind":"custom","title":"Three","points":10,"repeat":"daily"},{"kind":"custom","title":"Four","points":10,"repeat":"daily"}]}');
 SELECT string_agg(title,',' ORDER BY created_at,id) INTO titles FROM public.missions WHERE campaign_id=c;
 IF titles<>'One,Two,Three,Four' THEN RAISE EXCEPTION 'order: %',titles; END IF;
 SELECT config_revision INTO v FROM public.campaigns WHERE id=c;
 PERFORM public.gm_update_campaign_s39(O,c,v,'{"groups":[{"name":"School A","color":"sky"},{"name":"School B","color":"sun"}]}');
 IF (SELECT count(*) FROM public.campaign_groups WHERE campaign_id=c)<>2 THEN RAISE EXCEPTION 'groups were not kept'; END IF;
 SELECT id INTO g FROM public.campaign_groups WHERE campaign_id=c AND name='School A';
 r:=(public.gm_activate_free(O,c)->>'run_id')::uuid;
 p:=public.gm_enroll(c,r,'Dana',g,h);
 IF (SELECT group_id FROM public.participant_profiles WHERE id=p) IS DISTINCT FROM g THEN RAISE EXCEPTION 'group lost'; END IF;
 q:=public.gm_enroll(c,r,'Noa',NULL,repeat('b',64));
 BEGIN PERFORM public.gm_enroll(c,r,'X',gen_random_uuid(),repeat('c',64)); RAISE EXCEPTION 'foreign group accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 IF public.gm_participant_progress(r,p,h)->>'group_id'<>g::text OR (public.gm_participant_progress(r,p,h)->>'score')::numeric<>0 THEN RAISE EXCEPTION 'progress'; END IF;
 SELECT config_revision INTO v FROM public.campaigns WHERE id=c;
 PERFORM public.gm_update_campaign_s39(O,c,v,jsonb_build_object('groups',(SELECT jsonb_agg(jsonb_build_object('id',id,'name',name,'color',color)) FROM public.campaign_groups WHERE campaign_id=c)||'[{"name":"School C","color":"coral"}]'::jsonb));
 IF (SELECT count(*) FROM public.campaign_groups WHERE campaign_id=c)<>3 THEN RAISE EXCEPTION 'a running campaign could not add a group'; END IF;
 -- leaving groups out while running removes nobody
 PERFORM public.gm_update_campaign_s39(O,c,v+1,'{"groups":[]}');
 IF (SELECT count(*) FROM public.campaign_groups WHERE campaign_id=c)<>3 THEN RAISE EXCEPTION 'a running campaign lost a group'; END IF;
 j:=public.gm_public_snapshot_payload_v2(c)->'campaign';
 IF j->>'results_certified' IS DISTINCT FROM 'false' OR NOT j ? 'daily_challenge' THEN RAISE EXCEPTION 'certified too early: %',j; END IF;
 SET LOCAL session_replication_role=replica;
 UPDATE public.campaign_runs SET starts_at=now()-interval '3 days',ends_at=now()-interval '1 minute' WHERE id=r;
 INSERT INTO public.gm_r21_result_certificates(campaign_id,version,request_id,approved_by,digest,payload,approved_at) VALUES (c,1,gen_random_uuid(),O,h,'{}',clock_timestamp());
 SET LOCAL session_replication_role=origin;
 IF NOT public.gm_r126_certified(c,r) THEN RAISE EXCEPTION 'certified results are not shown'; END IF;
 IF public.gm_r78_my_tickets(c,r,p,h)->'wins'<>'[]'::jsonb THEN RAISE EXCEPTION 'a win out of nowhere'; END IF;
 SET LOCAL session_replication_role=replica;
 INSERT INTO public.gm_daily_surprise_claims(campaign_id,run_id,profile_id,campaign_day) VALUES (c,r,p,current_date) RETURNING id INTO g;
 INSERT INTO public.gm_r36_final_results(campaign_id,run_id,request_id,requested_by,awards) VALUES (c,r,gen_random_uuid(),O,jsonb_build_array(jsonb_build_object('prize','Bike','state','AWARDED','winning_claim_id',g),jsonb_build_object('prize','Book','state','UNAWARDED')));
 SET LOCAL session_replication_role=origin;
 IF public.gm_r78_my_tickets(c,r,p,h)->'wins'->0->>'prize' IS DISTINCT FROM 'Bike' OR jsonb_array_length(public.gm_r78_my_tickets(c,r,p,h)->'wins')<>1 THEN RAISE EXCEPTION 'the winner is not told: %',public.gm_r78_my_tickets(c,r,p,h); END IF;
 IF public.gm_r78_my_tickets(c,r,q,repeat('b',64))->'wins'<>'[]'::jsonb THEN RAISE EXCEPTION 'another person sees the win'; END IF;
 IF public.gm_s45_team_dashboard(O,c)->>'org_kind'<>'community' OR NOT public.gm_s45_team_dashboard(O,c)?'group_name' THEN RAISE EXCEPTION 'team dashboard'; END IF;
 RAISE NOTICE 'R126 PASS';
END $t$;
ROLLBACK;
\echo PASS
