-- R122: only a platform operator turns the emergency switch; everyone else is refused; the name stays short.
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('00000000-0000-4000-8000-00000122a001','op122@test',now()),('00000000-0000-4000-8000-00000122a002','other122@test',now());
INSERT INTO public.gm_platform_operators(user_id,active) VALUES ('00000000-0000-4000-8000-00000122a001',true);
DO $t$
DECLARE o uuid:='00000000-0000-4000-8000-00000122a001';
BEGIN
 IF public.gm_r122_emergency_get()<>'' THEN RAISE EXCEPTION 'on by default'; END IF;
 PERFORM public.gm_r122_emergency_set(o,'  מלחמת התקומה ');
 IF public.gm_r122_emergency_get()<>'מלחמת התקומה' THEN RAISE EXCEPTION 'not saved'; END IF;
 BEGIN PERFORM public.gm_r122_emergency_set('00000000-0000-4000-8000-00000122a002','x'); RAISE EXCEPTION 'stranger accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.gm_r122_emergency_set(o,repeat('א',41)); RAISE EXCEPTION 'long accepted';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 PERFORM public.gm_r122_emergency_set(o,'');
 IF public.gm_r122_emergency_get()<>'' THEN RAISE EXCEPTION 'not turned off'; END IF;
 IF has_function_privilege('anon','public.gm_r122_emergency_set(uuid,text)','EXECUTE') OR has_function_privilege('authenticated','public.gm_r122_emergency_get()','EXECUTE') THEN RAISE EXCEPTION 'open to clients'; END IF;
END $t$;
SELECT 'PASS r122 emergency switch' AS result;
ROLLBACK;
