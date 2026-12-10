-- Disposable PG17 only, after R3/R4/R5/R13 candidates. Test rollback.
BEGIN;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('c1300000-0000-4000-8000-000000000001','r13op@example.invalid',now()),('c1300000-0000-4000-8000-000000000002','r13owner@example.invalid',now()),('c1300000-0000-4000-8000-000000000003','r13other@example.invalid',now());
INSERT INTO public.gm_platform_operators(user_id,active) VALUES ('c1300000-0000-4000-8000-000000000001',true);
SET LOCAL ROLE service_role;
DO $$ DECLARE o uuid:='c1300000-0000-4000-8000-000000000001'; a uuid:='c1300000-0000-4000-8000-000000000002'; b uuid:='c1300000-0000-4000-8000-000000000003'; i uuid:='c1300000-0000-4000-8000-000000000004'; c uuid; p jsonb:='{"schema":1,"name":"QA","layout":"graphic","alignment":"center","frame":{"enabled":true,"inset":0.04,"width":4},"emphasis":{"value":1,"headline":1},"treatment":"solid","palette":{"bg":"#111111","accent":"#ffcc00"}}'; r jsonb;
BEGIN
 IF NOT public.gm_r13_profile_valid(p) OR public.gm_r13_profile_valid(p||'{"image":"https://evil.invalid"}') OR public.gm_r13_profile_valid(jsonb_set(p,'{frame,width}','100')) THEN RAISE EXCEPTION 'Profile validation failed'; END IF;
 r:=public.gm_r13_style_library_rpc(o,NULL,'save',i,0,p,false); IF r->>'version'<>'1' THEN RAISE EXCEPTION 'create failed';END IF;
 IF public.gm_r13_style_library_rpc(o,NULL,'save',i,0,p,false)<>r THEN RAISE EXCEPTION 'create retry failed';END IF;
 BEGIN PERFORM public.gm_r13_style_library_rpc(a,NULL,'save',i,1,p,true);RAISE EXCEPTION 'non operator mutation';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 r:=public.gm_r13_style_library_rpc(o,NULL,'save',i,1,p,true);IF r->>'version'<>'2' OR r->>'active'<>'true' THEN RAISE EXCEPTION 'publish failed';END IF;
 IF public.gm_r13_style_library_rpc(o,NULL,'save',i,1,p,true)<>r THEN RAISE EXCEPTION 'update retry failed';END IF;
 BEGIN PERFORM public.gm_r13_style_library_rpc(o,NULL,'save',i,1,p,false);RAISE EXCEPTION 'stale update accepted';EXCEPTION WHEN unique_violation THEN NULL;END;
 BEGIN PERFORM public.gm_r13_style_library_rpc(b,NULL,'list',NULL,NULL,NULL,NULL);RAISE EXCEPTION 'unscoped read';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 IF has_table_privilege('anon','public.gm_r13_style_library','SELECT') OR has_table_privilege('authenticated','public.gm_r13_style_library','SELECT') OR has_function_privilege('authenticated','public.gm_r13_style_library_rpc(uuid,uuid,text,uuid,integer,jsonb,boolean)','EXECUTE') THEN RAISE EXCEPTION 'Exposed style library';END IF;
END $$;
RESET ROLE;
ROLLBACK;
