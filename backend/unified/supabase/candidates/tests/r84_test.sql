-- Disposable-PG acceptance for R84 (operator-set recommended add-ons per org kind). Run after the full chain through R84. Prints PASS.
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO auth.users(id,email) VALUES ('00000000-0000-0000-0000-0000000084a1','owner84@test'),('00000000-0000-0000-0000-0000000084a2','op84@test');
INSERT INTO public.gm_platform_operators(user_id,active) VALUES ('00000000-0000-0000-0000-0000000084a2',true);
INSERT INTO public.organizations(id,owner_id,display_name) VALUES ('00000000-0000-0000-0000-0000000084b1','00000000-0000-0000-0000-0000000084a1','ארגון 84');
-- an "old" campaign: created before the trigger existed => kind_defaults stays null
ALTER TABLE public.campaigns DISABLE TRIGGER gm_r84_campaign_kind_defaults;
INSERT INTO public.campaigns(id,organization_id,slug,name,org_kind,status,goal_amount,goal_unit,duration_days) VALUES
 ('00000000-0000-0000-0000-0000000084c1','00000000-0000-0000-0000-0000000084b1','test-r84old','ישן','school','DRAFT',100,'עמודים',7);
ALTER TABLE public.campaigns ENABLE TRIGGER gm_r84_campaign_kind_defaults;
DO $t$ DECLARE m jsonb; g jsonb; r jsonb; BEGIN
 -- the old campaign behaves exactly as before: levels, streaks and goals on, notifications off
 m:=public.gm_default_campaign_modules('00000000-0000-0000-0000-0000000084c1');
 IF (m->>'personal_levels')<>'true' OR (m->>'streaks')<>'true' OR (m->>'goal_progress')<>'true' OR (m->>'campaign_notifications')<>'false' THEN RAISE EXCEPTION 'old campaign changed: %', m; END IF;
 -- seeded: school = raffle, achievements, daily-challenge
 g:=public.gm_r84_kind_defaults_get('00000000-0000-0000-0000-0000000084a2');
 IF jsonb_array_length(g->'rows')<>6 THEN RAISE EXCEPTION 'rows: %', g; END IF;
 -- a NEW school campaign: achievements on; streaks, goals, notifications off
 INSERT INTO public.campaigns(id,organization_id,slug,name,org_kind,status,goal_amount,goal_unit,duration_days) VALUES
  ('00000000-0000-0000-0000-0000000084c2','00000000-0000-0000-0000-0000000084b1','test-r84new','חדש','school','DRAFT',100,'עמודים',7);
 m:=public.gm_default_campaign_modules('00000000-0000-0000-0000-0000000084c2');
 IF (m->>'personal_levels')<>'true' OR (m->>'streaks')<>'false' OR (m->>'goal_progress')<>'false' OR (m->>'campaign_notifications')<>'false' OR (m->>'random_raffle')<>'false' THEN RAISE EXCEPTION 'new school campaign: %', m; END IF;
 -- operator changes school: streak + announcements + goals
 r:=public.gm_r84_kind_defaults_set('00000000-0000-0000-0000-0000000084a2','school','{streak,announcements,goals,raffle}','להתחיל קל');
 IF (r->>'changed')<>'true' THEN RAISE EXCEPTION 'not changed: %', r; END IF;
 IF (SELECT count(*) FROM public.gm_operator_audit WHERE action='kind_defaults.updated')<>1 THEN RAISE EXCEPTION 'audit missing'; END IF;
 -- same list again: no change, no second audit row
 r:=public.gm_r84_kind_defaults_set('00000000-0000-0000-0000-0000000084a2','school','{streak,announcements,goals,raffle}',NULL);
 IF (r->>'changed')<>'false' OR (SELECT count(*) FROM public.gm_operator_audit WHERE action='kind_defaults.updated')<>1 THEN RAISE EXCEPTION 'repeat audited'; END IF;
 -- the campaign created BEFORE the change keeps what it was given; the old one is untouched
 m:=public.gm_default_campaign_modules('00000000-0000-0000-0000-0000000084c2');
 IF (m->>'streaks')<>'false' OR (m->>'campaign_notifications')<>'false' THEN RAISE EXCEPTION 'existing campaign moved: %', m; END IF;
 m:=public.gm_default_campaign_modules('00000000-0000-0000-0000-0000000084c1');
 IF (m->>'personal_levels')<>'true' OR (m->>'campaign_notifications')<>'false' THEN RAISE EXCEPTION 'old campaign moved: %', m; END IF;
 -- a campaign created AFTER the change gets the new set
 INSERT INTO public.campaigns(id,organization_id,slug,name,org_kind,status,goal_amount,goal_unit,duration_days) VALUES
  ('00000000-0000-0000-0000-0000000084c3','00000000-0000-0000-0000-0000000084b1','test-r84new2','חדש 2','school','DRAFT',100,'עמודים',7);
 m:=public.gm_default_campaign_modules('00000000-0000-0000-0000-0000000084c3');
 IF (m->>'streaks')<>'true' OR (m->>'campaign_notifications')<>'true' OR (m->>'goal_progress')<>'true' OR (m->>'personal_levels')<>'false' THEN RAISE EXCEPTION 'new set: %', m; END IF;
 -- a goal-less campaign never gets goal progress even if recommended
 INSERT INTO public.campaigns(id,organization_id,slug,name,org_kind,status,duration_days) VALUES
  ('00000000-0000-0000-0000-0000000084c4','00000000-0000-0000-0000-0000000084b1','test-r84nogoal','בלי יעד','school','DRAFT',7);
 IF (public.gm_default_campaign_modules('00000000-0000-0000-0000-0000000084c4')->>'goal_progress')<>'false' THEN RAISE EXCEPTION 'goal without target'; END IF;
 -- the owner's read
 IF NOT (public.gm_r84_kind_defaults_for('00000000-0000-0000-0000-0000000084a1','00000000-0000-0000-0000-0000000084c3')->'addons') @> '"raffle"'::jsonb THEN RAISE EXCEPTION 'for(): %', public.gm_r84_kind_defaults_for('00000000-0000-0000-0000-0000000084a1','00000000-0000-0000-0000-0000000084c3'); END IF;
 BEGIN PERFORM public.gm_r84_kind_defaults_for('00000000-0000-0000-0000-0000000084a2','00000000-0000-0000-0000-0000000084c3'); RAISE EXCEPTION 'non-owner read allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 -- refusals
 BEGIN PERFORM public.gm_r84_kind_defaults_set('00000000-0000-0000-0000-0000000084a1','school','{streak}',NULL); RAISE EXCEPTION 'owner allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.gm_r84_kind_defaults_get('00000000-0000-0000-0000-0000000084a1'); RAISE EXCEPTION 'owner read allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.gm_r84_kind_defaults_set('00000000-0000-0000-0000-0000000084a2','school','{nope}',NULL); RAISE EXCEPTION 'unknown id allowed'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM public.gm_r84_kind_defaults_set('00000000-0000-0000-0000-0000000084a2','robots','{streak}',NULL); RAISE EXCEPTION 'unknown kind allowed'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM public.gm_r84_kind_defaults_set('00000000-0000-0000-0000-0000000084a2','school','{streak,goals,prizes,wheel,boxes,catch,tehillim}',NULL); RAISE EXCEPTION 'more than 6 allowed'; EXCEPTION WHEN invalid_parameter_value OR check_violation THEN NULL; END;
 RAISE NOTICE 'R84 PASS';
END $t$;
ROLLBACK;
