-- Disposable-PG acceptance for R21 (owner certifies the final results). Run after the full chain. Prints PASS.
-- Valid path: after the run ends and nothing waits for review, the owner previews the results and certifies them once; the same request
-- again returns the same certificate. Refusals: a stranger and a co-manager; an unknown action; a malformed digest; certifying while a
-- report waits for review; a digest that no longer matches; the same request with another digest. Certificates cannot be edited.
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('00000000-0000-0000-0000-0000000021a1','owner21@test',now()),('00000000-0000-0000-0000-0000000021a2','mgr21@test',now()),('00000000-0000-0000-0000-0000000021a3','x21@test',now());
DO $t$
DECLARE O uuid:='00000000-0000-0000-0000-0000000021a1'; M uuid:='00000000-0000-0000-0000-0000000021a2'; X uuid:='00000000-0000-0000-0000-0000000021a3';
 c uuid; r uuid; grpa uuid; pa uuid; mm uuid; s1 uuid; j jsonb; j2 jsonb; ok boolean; u uuid; rq uuid:=gen_random_uuid(); ta text:=repeat('a',64);
BEGIN
 c:=public.gm_create_campaign_s39(O,'{"name":"R21 QA","org_kind":"youth","competition":"group","duration_hours":72,"start_mode":"now","groups":[{"name":"A","color":"sky"},{"name":"B","color":"sun"}],"tasks":[{"kind":"custom","title":"Manual","points":10,"repeat":"unlimited","approval":"MANUAL"}]}');
 SELECT id INTO grpa FROM public.campaign_groups WHERE campaign_id=c AND name='A'; SELECT id INTO mm FROM public.missions WHERE campaign_id=c;
 INSERT INTO public.gm_campaign_staff(campaign_id,user_id,role,group_id,permissions) VALUES (c,M,'manager',NULL,ARRAY['read','review']);
 r:=(public.gm_activate_free(O,c)->>'run_id')::uuid;
 pa:=public.gm_enroll_with_recovery(c,r,'אלפא',grpa,ta,repeat('b',64));
 s1:=public.gm_submit(c,r,mm,pa,ta,gen_random_uuid(),1,'{"quantity":1}');
 -- before the end: nothing to certify
 j:=public.gm_r21_results(O,c,'preview',NULL,NULL,NULL);
 IF j->'snapshot'<>'null'::jsonb OR (j->>'eligible')::boolean THEN RAISE EXCEPTION 'eligible before the end: %',j; END IF;
 -- (a free run: move its whole 72-hour entitlement back by 4 days, so it ended a day ago and every free-run rule still holds)
 UPDATE public.campaign_runs SET starts_at=starts_at-interval '4 days', entitlement_activated_at=entitlement_activated_at-interval '4 days',
  entitlement_deadline_at=entitlement_deadline_at-interval '4 days', scheduled_end_at=scheduled_end_at-interval '4 days', ends_at=ends_at-interval '4 days' WHERE id=r;
 -- a report still waits: preview shows it, approval refused
 j:=public.gm_r21_results(O,c,'preview',NULL,NULL,NULL);
 IF (j->>'eligible')::boolean OR (j->'snapshot'->>'pending')::int<>1 THEN RAISE EXCEPTION 'pending preview: %',j; END IF;
 ok:=false; BEGIN PERFORM public.gm_r21_results(O,c,'approve',rq,j->>'digest',0); EXCEPTION WHEN check_violation THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'certified while pending'; END IF;
 PERFORM public.gm_approve(O,s1);
 j:=public.gm_r21_results(O,c,'preview',NULL,NULL,NULL);
 IF NOT (j->>'eligible')::boolean OR j->'snapshot'->>'points'<>'10' OR (j->'snapshot')::text LIKE '%אלפא%' THEN RAISE EXCEPTION 'preview: %',j; END IF;
 -- who may certify, and bad input
 FOREACH u IN ARRAY ARRAY[X,M] LOOP
  ok:=false; BEGIN PERFORM public.gm_r21_results(u,c,'preview',NULL,NULL,NULL); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'read by %',u; END IF;
  ok:=false; BEGIN PERFORM public.gm_r21_results(u,c,'approve',rq,j->>'digest',0); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'certified by %',u; END IF;
 END LOOP;
 ok:=false; BEGIN PERFORM public.gm_r21_results(O,c,'publish',NULL,NULL,NULL); EXCEPTION WHEN invalid_parameter_value THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'unknown action'; END IF;
 ok:=false; BEGIN PERFORM public.gm_r21_results(O,c,'approve',rq,'XYZ',0); EXCEPTION WHEN invalid_parameter_value THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'bad digest'; END IF;
 ok:=false; BEGIN PERFORM public.gm_r21_results(O,c,'approve',rq,repeat('0',64),0); EXCEPTION WHEN check_violation THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'stale digest certified'; END IF;
 -- certify once; the same request again is a replay; the same request with another digest is refused
 j2:=public.gm_r21_results(O,c,'approve',rq,j->>'digest',0);
 IF (j2->>'version')::int<>1 OR NOT (j2->>'current_matches_certificate')::boolean THEN RAISE EXCEPTION 'approve: %',j2; END IF;
 j2:=public.gm_r21_results(O,c,'approve',rq,j->>'digest',0);
 IF NOT (j2->>'replayed')::boolean OR (SELECT count(*) FROM public.gm_r21_result_certificates WHERE campaign_id=c)<>1 THEN RAISE EXCEPTION 'replay: %',j2; END IF;
 ok:=false; BEGIN PERFORM public.gm_r21_results(O,c,'approve',rq,repeat('1',64),0); EXCEPTION WHEN check_violation THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'request reused with another digest'; END IF;
 IF has_table_privilege('service_role','public.gm_r21_result_certificates','UPDATE') OR has_table_privilege('service_role','public.gm_r21_result_certificates','DELETE') THEN RAISE EXCEPTION 'certificates editable'; END IF;
 IF has_function_privilege('authenticated','public.gm_r21_results(uuid,uuid,text,uuid,text,integer)','EXECUTE') THEN RAISE EXCEPTION 'open to browser roles'; END IF;
 RAISE NOTICE 'R21 PASS';
END $t$;
ROLLBACK;
