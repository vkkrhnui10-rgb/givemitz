-- Disposable-PG acceptance for R22 (operator health readback and campaign paging). Run after the full chain. Prints PASS.
-- Valid path: an active platform operator reads health counts and pages through campaigns with a cursor, without repeats.
-- Refusals: a campaign owner (not an operator), an inactive operator, a half cursor, a page size of 0 or 101. Browser roles cannot run it.
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('00000000-0000-0000-0000-0000000022a1','op22@test',now()),('00000000-0000-0000-0000-0000000022a2','owner22@test',now()),('00000000-0000-0000-0000-0000000022a3','oldop22@test',now());
INSERT INTO public.gm_platform_operators(user_id,active) VALUES ('00000000-0000-0000-0000-0000000022a1',true),('00000000-0000-0000-0000-0000000022a3',false);
DO $t$
DECLARE P uuid:='00000000-0000-0000-0000-0000000022a1'; O uuid:='00000000-0000-0000-0000-0000000022a2'; Q uuid:='00000000-0000-0000-0000-0000000022a3'; i int; j jsonb; j2 jsonb; ok boolean; u uuid;
BEGIN
 FOR i IN 1..3 LOOP PERFORM public.gm_create_campaign_s39(O,jsonb_build_object('name','R22 QA '||i,'org_kind','youth','competition','group','duration_hours',72,'start_mode','now',
   'groups','[{"name":"A","color":"sky"},{"name":"B","color":"sun"}]'::jsonb,'tasks','[{"kind":"custom","title":"Ten","points":10,"repeat":"unlimited"}]'::jsonb)); END LOOP;
 j:=public.gm_r22_control_health(P);
 IF NOT (j ? 'publication' AND j ? 'billing' AND j ? 'ai' AND j ? 'public_media') THEN RAISE EXCEPTION 'health %',j; END IF;
 j:=public.gm_r22_campaign_page(P,NULL,NULL,2);
 IF jsonb_array_length(j->'items')<>2 OR j->'next_cursor' IS NULL OR j->'next_cursor'='null'::jsonb THEN RAISE EXCEPTION 'page 1 %',j; END IF;
 j2:=public.gm_r22_campaign_page(P,(j->'next_cursor'->>'before_at')::timestamptz,(j->'next_cursor'->>'before_id')::uuid,2);
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(j->'items') a JOIN jsonb_array_elements(j2->'items') b ON a->>'id'=b->>'id') THEN RAISE EXCEPTION 'repeat across pages'; END IF;
 FOREACH u IN ARRAY ARRAY[O,Q] LOOP
  ok:=false; BEGIN PERFORM public.gm_r22_control_health(u); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'health read by %',u; END IF;
  ok:=false; BEGIN PERFORM public.gm_r22_campaign_page(u,NULL,NULL,10); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'page read by %',u; END IF;
 END LOOP;
 ok:=false; BEGIN PERFORM public.gm_r22_campaign_page(P,now(),NULL,10); EXCEPTION WHEN invalid_parameter_value THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'half cursor'; END IF;
 ok:=false; BEGIN PERFORM public.gm_r22_campaign_page(P,NULL,NULL,0); EXCEPTION WHEN invalid_parameter_value THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'limit 0'; END IF;
 ok:=false; BEGIN PERFORM public.gm_r22_campaign_page(P,NULL,NULL,101); EXCEPTION WHEN invalid_parameter_value THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'limit 101'; END IF;
 IF has_function_privilege('authenticated','public.gm_r22_control_health(uuid)','EXECUTE') OR has_function_privilege('anon','public.gm_r22_campaign_page(uuid,timestamptz,uuid,integer)','EXECUTE') THEN RAISE EXCEPTION 'open to browser roles'; END IF;
 RAISE NOTICE 'R22 PASS';
END $t$;
ROLLBACK;
