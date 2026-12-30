-- R120: a line in a font of its own; only an approved, active one.
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('00000000-0000-0000-0000-00000000a201','font120@test',now());
DO $t$
DECLARE d jsonb; F uuid:='22222222-2222-4222-8222-222222222120'; T uuid:='22222222-2222-4222-8222-222222222121'; bad jsonb; w text;
BEGIN
 INSERT INTO public.gm_studio_assets(id,kind,name,spec,active,updated_by) SELECT F,'font','R120 font','{}'::jsonb,true,'00000000-0000-0000-0000-00000000a201';
 INSERT INTO public.gm_studio_assets(id,kind,name,spec,active,updated_by) SELECT T,'tip','R120 tip','{}'::jsonb,true,'00000000-0000-0000-0000-00000000a201';
 SELECT jsonb_build_object('schema',2,'assets','[]'::jsonb,'scene',jsonb_build_array(jsonb_build_object('id','u-a','kind','text','x',.5,'y',.5,'w',.5,'h',.5,'rotation',0,'opacity',1,'visible',true,'locked',false,'binding',null,'text','x','color','#112233','size',40,'weight',700,'align','center','direction','rtl','font','brand','spacing',0,'lineHeight',1.1,'shadow',null,'gradient',null)),
  'base',jsonb_build_object('schema',1,'type','achievement','theme','youth','format','square','content','{"title":"a","headline":"b","footer":"","badge":""}'::jsonb,'palette','{"bg":"#112233","accent":"#ffffff"}'::jsonb,'fontId',null,'numberFontId',null,'background',null,'logo',null,
  'layers',(SELECT jsonb_agg(jsonb_build_object('id',i,'x',.5,'y',.5,'w',.5,'h',.1,'size',40,'color','#ffffff','align','center','weight',700,'visible',true)) FROM unnest(ARRAY['title','headline','value','unit','second','third','footer','badge','logo']) i))) INTO d;
 FOREACH w IN ARRAY ARRAY['brand','number','default',F::text] LOOP
  IF NOT public.gm_r4_pro_valid(jsonb_set(d,'{scene,0,font}',to_jsonb(w))) THEN RAISE EXCEPTION 'refused %',w; END IF; END LOOP;
 FOREACH bad IN ARRAY ARRAY[to_jsonb(gen_random_uuid()::text),to_jsonb(T::text),to_jsonb(upper(F::text)||''),'"Arial"'::jsonb,'""'::jsonb,'null'::jsonb,'5'::jsonb] LOOP
  IF bad<>to_jsonb(F::text) AND public.gm_r4_pro_valid(jsonb_set(d,'{scene,0,font}',bad)) THEN RAISE EXCEPTION 'accepted %',bad; END IF; END LOOP;
 UPDATE public.gm_studio_assets SET active=false WHERE id=F;
 IF public.gm_r4_pro_valid(jsonb_set(d,'{scene,0,font}',to_jsonb(F::text))) THEN RAISE EXCEPTION 'an inactive font'; END IF;
 IF has_function_privilege('authenticated','public.gm_r4_pro_valid(jsonb)','execute') OR NOT has_function_privilege('service_role','public.gm_r4_pro_valid(jsonb)','execute') THEN RAISE EXCEPTION 'grants changed'; END IF;
 RAISE NOTICE 'R120 PASS';
END $t$;
ROLLBACK;
\echo PASS
