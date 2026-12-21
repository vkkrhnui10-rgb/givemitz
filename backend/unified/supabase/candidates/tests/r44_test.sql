-- Disposable-PG acceptance for R44 ("appear in Google" switch). Run after the full chain. Prints PASS.
-- Valid path: the owner turns search on for an active campaign; the public page says indexable and the sitemap lists it; off always works.
-- Refusals: a stranger, a co-manager, a draft campaign, and missing arguments. Default is off. Not executable by browser roles.
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('00000000-0000-0000-0000-0000000044a1','owner44@test',now()),('00000000-0000-0000-0000-0000000044a2','mgr44@test',now()),('00000000-0000-0000-0000-0000000044a3','x44@test',now());
DO $t$
DECLARE O uuid:='00000000-0000-0000-0000-0000000044a1'; M uuid:='00000000-0000-0000-0000-0000000044a2'; X uuid:='00000000-0000-0000-0000-0000000044a3'; c uuid; d uuid; s text; ok boolean; u uuid; j jsonb;
BEGIN
 c:=public.gm_create_campaign_s39(O,'{"name":"R44 QA","org_kind":"youth","competition":"group","duration_hours":72,"start_mode":"now","groups":[{"name":"A","color":"sky"},{"name":"B","color":"sun"}],"tasks":[{"kind":"custom","title":"Ten","points":10,"repeat":"unlimited"}]}');
 d:=public.gm_create_campaign_s39(O,'{"name":"R44 draft","org_kind":"youth","competition":"group","duration_hours":72,"start_mode":"now","groups":[{"name":"A","color":"sky"},{"name":"B","color":"sun"}],"tasks":[{"kind":"custom","title":"Ten","points":10,"repeat":"unlimited"}]}');
 INSERT INTO public.gm_campaign_staff(campaign_id,user_id,role,group_id,permissions) VALUES (c,M,'manager',NULL,ARRAY['read','review']);
 PERFORM public.gm_activate_free(O,c);
 SELECT slug INTO s FROM public.campaigns WHERE id=c;
 IF (SELECT search_indexable FROM public.campaigns WHERE id=c) OR (public.gm_public_search_page(s)->>'indexable')::boolean THEN RAISE EXCEPTION 'default on'; END IF;
 FOREACH u IN ARRAY ARRAY[X,M] LOOP
  ok:=false; BEGIN PERFORM public.gm_set_campaign_search(u,c,true); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'switched by %',u; END IF;
 END LOOP;
 ok:=false; BEGIN PERFORM public.gm_set_campaign_search(O,d,true); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'draft indexed'; END IF;
 ok:=false; BEGIN PERFORM public.gm_set_campaign_search(O,c,NULL); EXCEPTION WHEN invalid_parameter_value THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'null switch'; END IF;
 j:=public.gm_set_campaign_search(O,c,true);
 IF NOT (j->>'search_indexable')::boolean OR NOT (public.gm_public_search_page(s)->>'indexable')::boolean OR NOT EXISTS(SELECT 1 FROM public.gm_public_search_listing() l WHERE l.slug=s) THEN RAISE EXCEPTION 'on: %',j; END IF;
 IF public.gm_public_search_page((SELECT slug FROM public.campaigns WHERE id=d)) IS NOT NULL THEN RAISE EXCEPTION 'draft page shown'; END IF;
 PERFORM public.gm_set_campaign_search(O,d,false);  -- off is always allowed
 PERFORM public.gm_set_campaign_search(O,c,false);
 IF EXISTS(SELECT 1 FROM public.gm_public_search_listing() l WHERE l.slug=s) THEN RAISE EXCEPTION 'off still listed'; END IF;
 IF has_function_privilege('anon','public.gm_set_campaign_search(uuid,uuid,boolean)','EXECUTE') OR has_function_privilege('authenticated','public.gm_public_search_listing(integer)','EXECUTE') THEN RAISE EXCEPTION 'open to browser roles'; END IF;
 RAISE NOTICE 'R44 PASS';
END $t$;
ROLLBACK;
