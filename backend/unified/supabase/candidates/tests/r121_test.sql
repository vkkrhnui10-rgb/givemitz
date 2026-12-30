-- R121: a group may name the school it is in; only its owner, only a sensible name.
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('00000000-0000-4000-8000-00000121a001','unit121@test',now());
INSERT INTO public.organizations(id,owner_id,display_name) VALUES ('00000000-0000-4000-8000-00000121a0b1','00000000-0000-4000-8000-00000121a001','ארגון 121');
INSERT INTO public.campaigns(id,organization_id,slug,name,org_kind,status,description) VALUES ('00000000-0000-4000-8000-00000121a0c1','00000000-0000-4000-8000-00000121a0b1','test-r121','בדיקה 121','school','DRAFT','');
DO $t$
DECLARE o uuid:='00000000-0000-4000-8000-00000121a001'; c uuid:='00000000-0000-4000-8000-00000121a0c1'; v int; g uuid; bad jsonb;
BEGIN
 SELECT config_revision INTO v FROM public.campaigns WHERE id=c;
 PERFORM public.gm_update_campaign_s39(o,c,v,jsonb_build_object('competition','group','groups',jsonb_build_array(
   jsonb_build_object('name','ו1 אורט','unit',' אורט '),jsonb_build_object('name','ו1 עמל'))));
 IF (SELECT unit FROM public.campaign_groups WHERE campaign_id=c AND name='ו1 אורט')<>'אורט' OR (SELECT unit FROM public.campaign_groups WHERE campaign_id=c AND name='ו1 עמל') IS NOT NULL THEN RAISE EXCEPTION 'unit not saved'; END IF;
 SELECT id INTO g FROM public.campaign_groups WHERE campaign_id=c AND name='ו1 אורט';
 FOREACH bad IN ARRAY ARRAY[to_jsonb(repeat('א',81)),'5'::jsonb,'{}'::jsonb] LOOP
  SELECT config_revision INTO v FROM public.campaigns WHERE id=c;
  BEGIN
   PERFORM public.gm_update_campaign_s39(o,c,v,jsonb_build_object('groups',jsonb_build_array(jsonb_build_object('id',g,'name','ו1 אורט','unit',bad),jsonb_build_object('name','חדשה'))));
   RAISE EXCEPTION 'accepted %',bad;
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 END LOOP;
 IF has_function_privilege('authenticated','public.gm_update_campaign_s39(uuid,uuid,integer,jsonb)','execute') THEN RAISE EXCEPTION 'grants changed'; END IF;
 RAISE NOTICE 'R121 PASS';
END $t$;
ROLLBACK;
\echo PASS
