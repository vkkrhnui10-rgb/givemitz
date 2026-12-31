-- R127: only an operator, only a running package, never below the people who joined, and written in the log.
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('00000000-0000-0000-0000-00000000a271','owner127@test',now()),('00000000-0000-0000-0000-00000000a272','op127@test',now());
INSERT INTO public.gm_platform_operators(user_id,active) VALUES('00000000-0000-0000-0000-00000000a272',true);
DO $t$
DECLARE O uuid:='00000000-0000-0000-0000-00000000a271'; A uuid:='00000000-0000-0000-0000-00000000a272'; c uuid; r uuid;
BEGIN
 c:=public.gm_create_campaign_s39(O,'{"name":"R127 QA","org_kind":"community","competition":"none","duration_hours":72,"start_mode":"now","tasks":[{"kind":"custom","title":"One","points":10,"repeat":"daily"}]}');
 BEGIN PERFORM public.gm_r127_set_capacity(A,c,1000,'agreed with the city'); RAISE EXCEPTION 'a draft was changed'; EXCEPTION WHEN check_violation THEN NULL; END;
 PERFORM public.gm_s46_grant(A,c,gen_random_uuid(),'extended',14,'city rehearsal');
 BEGIN PERFORM public.gm_r127_set_capacity(O,c,1000,'I would like more'); RAISE EXCEPTION 'an owner raised it'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.gm_r127_set_capacity(A,c,50000,'far too many'); RAISE EXCEPTION 'no ceiling'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 PERFORM public.gm_r127_set_capacity(A,c,2500,'agreed with the city');
 IF (SELECT participant_limit FROM public.campaign_runs WHERE campaign_id=c)<>2500 THEN RAISE EXCEPTION 'not set'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.gm_operator_audit WHERE action='campaign.capacity' AND metadata->>'campaign_id'=c::text AND metadata->>'from'='350') THEN RAISE EXCEPTION 'not in the log'; END IF;
 RAISE NOTICE 'R127 PASS';
END $t$;
ROLLBACK;
\echo PASS
