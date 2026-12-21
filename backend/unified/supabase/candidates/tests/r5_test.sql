-- Disposable-PG acceptance for R5 (impact milestones for the studio). Run after the full chain. Prints PASS.
-- Valid path: the owner lists milestones the campaign really reached (here: 10 registered participants), verifies one and marks it
-- published once. Refusals: a stranger; a guide whose studio is limited to one group; a co-manager marking it published (owner only);
-- an unknown action; a milestone of another campaign. Not executable by browser roles.
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('00000000-0000-0000-0000-0000000005a1','owner05@test',now()),('00000000-0000-0000-0000-0000000005a2','mgr05@test',now()),
 ('00000000-0000-0000-0000-0000000005a3','guide05@test',now()),('00000000-0000-0000-0000-0000000005a4','x05@test',now());
DO $t$
DECLARE O uuid:='00000000-0000-0000-0000-0000000005a1'; M uuid:='00000000-0000-0000-0000-0000000005a2'; G uuid:='00000000-0000-0000-0000-0000000005a3'; X uuid:='00000000-0000-0000-0000-0000000005a4';
 c uuid; c2 uuid; r uuid; grpa uuid; i int; j jsonb; mid uuid; ok boolean;
BEGIN
 c:=public.gm_create_campaign_s39(O,'{"name":"R5 QA","org_kind":"youth","competition":"group","duration_hours":72,"start_mode":"now","groups":[{"name":"A","color":"sky"},{"name":"B","color":"sun"}],"tasks":[{"kind":"custom","title":"Ten","points":10,"repeat":"unlimited"}]}');
 c2:=public.gm_create_campaign_s39(O,'{"name":"R5 QA 2","org_kind":"youth","competition":"group","duration_hours":72,"start_mode":"now","groups":[{"name":"A","color":"sky"},{"name":"B","color":"sun"}],"tasks":[{"kind":"custom","title":"Ten","points":10,"repeat":"unlimited"}]}');
 SELECT id INTO grpa FROM public.campaign_groups WHERE campaign_id=c AND name='A';
 INSERT INTO public.gm_campaign_staff(campaign_id,user_id,role,group_id,permissions) VALUES (c,M,'manager',NULL,ARRAY['read','review','studio']),(c,G,'guide',grpa,ARRAY['read','review','studio']);
 r:=(public.gm_activate_free(O,c)->>'run_id')::uuid;
 FOR i IN 1..10 LOOP PERFORM public.gm_enroll_with_recovery(c,r,'משתתף '||i,grpa,lpad(to_hex(i),64,'a'),lpad(to_hex(i),64,'b')); END LOOP;
 -- the run started at clock time, later than now() of this test transaction: move the whole free entitlement back one hour
 UPDATE public.campaign_runs SET starts_at=starts_at-interval '1 hour', entitlement_activated_at=entitlement_activated_at-interval '1 hour',
  entitlement_deadline_at=entitlement_deadline_at-interval '1 hour', scheduled_end_at=scheduled_end_at-interval '1 hour', ends_at=ends_at-interval '1 hour' WHERE id=r;
 j:=public.gm_r5_milestones(O,c,'list');
 SELECT (ms->>'id')::uuid INTO mid FROM jsonb_array_elements(j) e(ms) WHERE ms->>'kind'='participants' AND (ms->>'threshold')::int=10;
 IF mid IS NULL THEN RAISE EXCEPTION 'no 10-participants milestone: %',j; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(j) e(ms) WHERE ms->>'kind'='participants' AND (ms->>'threshold')::int>10) THEN RAISE EXCEPTION 'unreached milestone listed'; END IF;
 -- refusals
 ok:=false; BEGIN PERFORM public.gm_r5_milestones(X,c,'list'); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'stranger listed'; END IF;
 ok:=false; BEGIN PERFORM public.gm_r5_milestones(G,c,'list'); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'group guide listed campaign-wide milestones'; END IF;
 ok:=false; BEGIN PERFORM public.gm_r5_milestones(O,c,'delete',mid); EXCEPTION WHEN invalid_parameter_value THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'unknown action'; END IF;
 ok:=false; BEGIN PERFORM public.gm_r5_milestones(O,c,'verify',NULL); EXCEPTION WHEN invalid_parameter_value THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'verify without id'; END IF;
 ok:=false; BEGIN PERFORM public.gm_r5_milestones(M,c,'mark-published',mid); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'co-manager published'; END IF;
 ok:=false; BEGIN PERFORM public.gm_r5_milestones(O,c2,'verify',mid); EXCEPTION WHEN insufficient_privilege OR check_violation THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'milestone through another campaign'; END IF;
 -- verify, then publish once (it leaves the list)
 IF (public.gm_r5_milestones(O,c,'verify',mid)->>'id')::uuid<>mid THEN RAISE EXCEPTION 'verify'; END IF;
 PERFORM public.gm_r5_milestones(O,c,'mark-published',mid);
 IF (SELECT published_at FROM public.gm_r5_milestones WHERE id=mid) IS NULL OR EXISTS(SELECT 1 FROM jsonb_array_elements(public.gm_r5_milestones(O,c,'list')) e(ms) WHERE (ms->>'id')::uuid=mid) THEN RAISE EXCEPTION 'publish'; END IF;
 IF has_function_privilege('authenticated','public.gm_r5_milestones(uuid,uuid,text,uuid)','EXECUTE') OR has_table_privilege('anon','public.gm_r5_milestones','SELECT') THEN RAISE EXCEPTION 'open to browser roles'; END IF;
 RAISE NOTICE 'R5 PASS';
END $t$;
ROLLBACK;
