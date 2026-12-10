-- DISPOSABLE PG17 ONLY, after all base migrations and candidates through R46. Rolled back.
BEGIN;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('c4600000-0000-4000-8000-000000000001','r46owner@example.invalid',now()),('c4600000-0000-4000-8000-000000000002','r46other@example.invalid',now());
SET LOCAL ROLE service_role;
DO $$ DECLARE o uuid:='c4600000-0000-4000-8000-000000000001'; x uuid:='c4600000-0000-4000-8000-000000000002'; c uuid; r jsonb;
 ok jsonb:='[{"name":"מתחיל","icon":"🌱","at":0},{"name":"אלוף","icon":"🏆","at":100},{"name":"אגדה","icon":"💎","at":500}]';
 bad jsonb[]:=ARRAY['[{"name":"א","icon":"⭐","at":0}]','[{"name":"א","icon":"⭐","at":5},{"name":"ב","icon":"⭐","at":10}]',
  '[{"name":"א","icon":"⭐","at":0},{"name":"ב","icon":"⭐","at":0}]','[{"name":"א","icon":"⭐","at":0,"x":1},{"name":"ב","icon":"⭐","at":10}]',
  '[{"name":"12345678901234567","icon":"⭐","at":0},{"name":"ב","icon":"⭐","at":10}]','[{"name":"<b>","icon":"⭐","at":0},{"name":"ב","icon":"⭐","at":10}]',
  '[{"name":"א","icon":"⭐","at":0},{"name":"ב","icon":"⭐","at":1.5}]','[{"name":"א","icon":"⭐","at":0},{"name":"ב","icon":"⭐","at":-3}]',
  '[{"name":" א","icon":"⭐","at":0},{"name":"ב","icon":"⭐","at":10}]','{"name":"א"}']::jsonb[]; b jsonb;
BEGIN
 c:=public.gm_create_campaign_s39(o,'{"name":"R46 QA","org_kind":"youth","competition":"group","duration_hours":72,"start_mode":"now","groups":[{"name":"אש","color":"spark"},{"name":"מים","color":"sky"}],"tasks":[{"kind":"custom","title":"QA task","points":1,"repeat":"unlimited"}]}');
 r:=public.gm_admin_campaign_record(o,c);
 IF r->'levels'<>'[]'::jsonb OR r->'search_indexable'<>'false'::jsonb THEN RAISE EXCEPTION 'owner record missing R44/R46 fields: %', r; END IF;
 r:=public.gm_set_campaign_levels(o,c,ok); IF r->>'changed'<>'true' OR r->'levels'<>ok THEN RAISE EXCEPTION 'set failed'; END IF;
 IF public.gm_admin_campaign_record(o,c)->'levels'<>ok THEN RAISE EXCEPTION 'read back failed'; END IF;
 r:=public.gm_set_campaign_levels(o,c,ok); IF r->>'changed'<>'false' THEN RAISE EXCEPTION 'no-op wrote'; END IF;
 IF (SELECT count(*) FROM public.audit_events WHERE campaign_id=c AND action='campaign.levels.updated')<>1 THEN RAISE EXCEPTION 'audit count'; END IF;
 FOREACH b IN ARRAY bad LOOP
  BEGIN PERFORM public.gm_set_campaign_levels(o,c,b); RAISE EXCEPTION 'invalid accepted: %', b; EXCEPTION WHEN SQLSTATE '22023' THEN NULL; END;
 END LOOP;
 BEGIN PERFORM public.gm_set_campaign_levels(x,c,ok); RAISE EXCEPTION 'foreign owner wrote'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN UPDATE public.campaigns SET levels='[{"name":"א","icon":"⭐","at":3}]' WHERE id=c; RAISE EXCEPTION 'check bypassed'; EXCEPTION WHEN check_violation THEN NULL; END;
 r:=public.gm_set_campaign_levels(o,c,NULL); IF r->'levels'<>'[]'::jsonb OR public.gm_admin_campaign_record(o,c)->'levels'<>'[]'::jsonb THEN RAISE EXCEPTION 'reset failed'; END IF;
 IF has_function_privilege('anon','public.gm_set_campaign_levels(uuid,uuid,jsonb)','EXECUTE') OR has_function_privilege('authenticated','public.gm_set_campaign_levels(uuid,uuid,jsonb)','EXECUTE')
  OR has_function_privilege('anon','public.gm_admin_campaign_record(uuid,uuid)','EXECUTE') OR has_function_privilege('anon','public.gm_r46_levels_valid(jsonb)','EXECUTE') THEN RAISE EXCEPTION 'exposed'; END IF;
 -- public snapshot carries the ranks (names/thresholds only) once the campaign is active
 PERFORM public.gm_set_campaign_levels(o,c,ok);
 PERFORM public.gm_activate_free(o,c);
 r:=public.gm_public_snapshot_payload_v2(c);
 IF r IS NULL OR r->'campaign'->'levels'<>ok THEN RAISE EXCEPTION 'snapshot levels missing: %', r->'campaign'; END IF;
 UPDATE public.campaigns SET status='ENDED' WHERE id=c;
 BEGIN PERFORM public.gm_set_campaign_levels(o,c,ok); RAISE EXCEPTION 'ended campaign changed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
ROLLBACK;
