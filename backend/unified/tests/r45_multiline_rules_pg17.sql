-- DISPOSABLE PG17 ONLY, after all base migrations and the R45 candidate. Rolled back.
BEGIN;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('c4500000-0000-4000-8000-000000000001','r45owner@example.invalid',now());
SET LOCAL ROLE service_role;
DO $$ DECLARE o uuid:='c4500000-0000-4000-8000-000000000001'; c uuid;
BEGIN
 c:=public.gm_create_campaign_s39(o,'{"name":"R45 QA","org_kind":"community","competition":"none","duration_hours":72,"start_mode":"now","tasks":[{"kind":"custom","title":"QA task","points":1,"repeat":"unlimited"}]}');
 -- multi-line rules (newline, CRLF, tab) are accepted
 PERFORM public.gm_set_campaign_story(o,c,jsonb_build_object('rules',E'שורה ראשונה\nשורה שנייה\r\n\tשורה שלישית'));
 -- everything else that was refused stays refused
 BEGIN PERFORM public.gm_set_campaign_story(o,c,jsonb_build_object('rules',E'bell'||chr(7)));RAISE EXCEPTION 'control char accepted';EXCEPTION WHEN SQLSTATE '22023' THEN NULL;END;
 BEGIN PERFORM public.gm_set_campaign_story(o,c,jsonb_build_object('rules',E'<b>x</b>'));RAISE EXCEPTION 'html accepted';EXCEPTION WHEN SQLSTATE '22023' THEN NULL;END;
 BEGIN PERFORM public.gm_set_campaign_story(o,c,jsonb_build_object('rules',E'see https://evil.example'));RAISE EXCEPTION 'url accepted';EXCEPTION WHEN SQLSTATE '22023' THEN NULL;END;
 BEGIN PERFORM public.gm_set_campaign_story(o,c,jsonb_build_object('rules',repeat('a',1801)));RAISE EXCEPTION 'too long accepted';EXCEPTION WHEN SQLSTATE '22023' THEN NULL;END;
 IF has_function_privilege('anon','public.gm_set_campaign_story(uuid,uuid,jsonb)','EXECUTE') OR has_function_privilege('authenticated','public.gm_set_campaign_story(uuid,uuid,jsonb)','EXECUTE') THEN RAISE EXCEPTION 'story rpc exposed';END IF;
END $$;
RESET ROLE;
ROLLBACK;
