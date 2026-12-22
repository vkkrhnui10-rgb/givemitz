-- Behaviour test for R84 (recommended add-ons per kind; applied on staging). Run after the full chain. Prints PASS.
-- Positive: exactly 6 add-ons are accepted; repeats in the list are stored once; an empty list switches every switchable module off for
--   a new campaign; a big add-on (raffle, wheel, boxes) is only recommended and never turns a module on; the reason is cut to 300.
-- Refused: an operator who is no longer active; a null list; 7 entries even when one repeats (the limit counts what was sent).
-- Boundary: a campaign created with its own kind_defaults keeps them (the trigger fills only a missing value); a value that is not
--   true/false is ignored; "streak" never turns streaks on for a one-day campaign.
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO auth.users(id,email) VALUES ('00000000-0000-0000-0000-00000084b0a1','owner84b@test'),('00000000-0000-0000-0000-00000084b0a2','op84b@test'),('00000000-0000-0000-0000-00000084b0a3','oldop84b@test');
INSERT INTO public.gm_platform_operators(user_id,active) VALUES ('00000000-0000-0000-0000-00000084b0a2',true),('00000000-0000-0000-0000-00000084b0a3',false);
INSERT INTO public.organizations(id,owner_id,display_name) VALUES ('00000000-0000-0000-0000-00000084b0b1','00000000-0000-0000-0000-00000084b0a1','ארגון 84ב');
DO $t$ DECLARE OP uuid:='00000000-0000-0000-0000-00000084b0a2'; OLD uuid:='00000000-0000-0000-0000-00000084b0a3'; ORG uuid:='00000000-0000-0000-0000-00000084b0b1';
 r jsonb; m jsonb; ok boolean; k text;
BEGIN
 -- positive: exactly 6
 r:=public.gm_r84_kind_defaults_set(OP,'youth','{achievements,streak,goals,announcements,prizes,hall-of-fame}','שש');
 IF jsonb_array_length(r->'addons')<>6 THEN RAISE EXCEPTION 'R84 behaviour: six not stored: %',r; END IF;
 -- positive: repeats stored once
 r:=public.gm_r84_kind_defaults_set(OP,'family','{wheel,wheel,streak}',NULL);
 IF r->'addons'<>'["wheel","streak"]'::jsonb THEN RAISE EXCEPTION 'R84 behaviour: repeats: %',r; END IF;
 -- positive: the reason is cut to 300 characters in the audit row
 PERFORM public.gm_r84_kind_defaults_set(OP,'community',ARRAY['tehillim'],repeat('א',400));
 IF (SELECT char_length(metadata->>'reason') FROM public.gm_operator_audit WHERE action='kind_defaults.updated' AND metadata->>'kind'='community')<>300 THEN
  RAISE EXCEPTION 'R84 behaviour: reason not cut to 300'; END IF;

 -- refused
 ok:=false; BEGIN PERFORM public.gm_r84_kind_defaults_set(OLD,'youth','{streak}',NULL); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'R84 behaviour: an inactive operator changed the defaults'; END IF;
 ok:=false; BEGIN PERFORM public.gm_r84_kind_defaults_get(OLD); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'R84 behaviour: an inactive operator read the defaults'; END IF;
 ok:=false; BEGIN PERFORM public.gm_r84_kind_defaults_set(OP,'youth',NULL,NULL); EXCEPTION WHEN invalid_parameter_value THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'R84 behaviour: a null list was accepted'; END IF;
 ok:=false; BEGIN PERFORM public.gm_r84_kind_defaults_set(OP,'youth','{achievements,streak,goals,announcements,prizes,hall-of-fame,streak}',NULL); EXCEPTION WHEN invalid_parameter_value THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'R84 behaviour: 7 entries were accepted'; END IF;
 IF (SELECT cardinality(addons) FROM public.gm_r84_kind_defaults WHERE org_kind='youth')<>6 THEN RAISE EXCEPTION 'R84 behaviour: a refused call changed the row'; END IF;

 -- positive: an empty list -> a new campaign starts with every switchable module off
 PERFORM public.gm_r84_kind_defaults_set(OP,'school','{}',NULL);
 INSERT INTO public.campaigns(id,organization_id,slug,name,org_kind,status,goal_amount,goal_unit,duration_days) VALUES
  ('00000000-0000-0000-0000-00000084b0c1',ORG,'test-r84b-empty','ריק','school','DRAFT',100,'עמודים',7);
 m:=public.gm_default_campaign_modules('00000000-0000-0000-0000-00000084b0c1');
 FOREACH k IN ARRAY ARRAY['personal_levels','streaks','goal_progress','campaign_notifications','prize_gallery','individual_leaderboard','leader_change_alert','daily_surprise_button'] LOOP
  IF (m->>k)<>'false' THEN RAISE EXCEPTION 'R84 behaviour: empty list left % on: %',k,m; END IF; END LOOP;
 IF (m->>'countdown')<>'true' OR (m->>'mission_cards')<>'true' THEN RAISE EXCEPTION 'R84 behaviour: the base modules changed: %',m; END IF;

 -- positive: big add-ons are only a recommendation
 PERFORM public.gm_r84_kind_defaults_set(OP,'other','{raffle,wheel,boxes,catch,live-quiz,tehillim}',NULL);
 INSERT INTO public.campaigns(id,organization_id,slug,name,org_kind,status,duration_days) VALUES ('00000000-0000-0000-0000-00000084b0c2',ORG,'test-r84b-big','גדול','other','DRAFT',7);
 m:=public.gm_default_campaign_modules('00000000-0000-0000-0000-00000084b0c2');
 IF (m->>'random_raffle')<>'false' OR (m->>'raffle_tickets')<>'false' OR (m->>'daily_surprise_button')<>'false' THEN RAISE EXCEPTION 'R84 behaviour: a big add-on switched a module on: %',m; END IF;

 -- boundary: a campaign created with its own value keeps it; non-boolean values are ignored
 INSERT INTO public.campaigns(id,organization_id,slug,name,org_kind,status,duration_days,kind_defaults) VALUES
  ('00000000-0000-0000-0000-00000084b0c3',ORG,'test-r84b-own','משלו','school','DRAFT',7,'{"campaign_notifications":true,"prize_gallery":"yes","streaks":1}');
 IF (SELECT kind_defaults->>'campaign_notifications' FROM public.campaigns WHERE id='00000000-0000-0000-0000-00000084b0c3')<>'true' THEN RAISE EXCEPTION 'R84 behaviour: the trigger replaced a given value'; END IF;
 m:=public.gm_default_campaign_modules('00000000-0000-0000-0000-00000084b0c3');
 IF (m->>'campaign_notifications')<>'true' OR (m->>'prize_gallery')<>'false' OR (m->>'streaks')<>'true' THEN RAISE EXCEPTION 'R84 behaviour: own values: %',m; END IF;

 -- boundary: streak recommended, but a one-day campaign has no streaks
 PERFORM public.gm_r84_kind_defaults_set(OP,'family','{streak}',NULL);
 INSERT INTO public.campaigns(id,organization_id,slug,name,org_kind,status,duration_days) VALUES ('00000000-0000-0000-0000-00000084b0c4',ORG,'test-r84b-day','יום','family','DRAFT',1);
 IF (public.gm_default_campaign_modules('00000000-0000-0000-0000-00000084b0c4')->>'streaks')<>'false' THEN RAISE EXCEPTION 'R84 behaviour: streaks on a one-day campaign'; END IF;
 INSERT INTO public.campaigns(id,organization_id,slug,name,org_kind,status,duration_days) VALUES ('00000000-0000-0000-0000-00000084b0c5',ORG,'test-r84b-two','יומיים','family','DRAFT',2);
 IF (public.gm_default_campaign_modules('00000000-0000-0000-0000-00000084b0c5')->>'streaks')<>'true' THEN RAISE EXCEPTION 'R84 behaviour: no streaks on a two-day campaign'; END IF;
 RAISE NOTICE 'R84 behaviour PASS';
END $t$;
ROLLBACK;
