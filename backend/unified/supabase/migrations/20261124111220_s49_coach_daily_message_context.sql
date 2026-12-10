-- S49: renew daily checklist state by campaign-local date, keep permanent tasks.
DO $$ DECLARE s text; a text; b text; BEGIN
 s:=pg_get_functiondef('public.gm_s42_coach(uuid,uuid,text,boolean)'::regprocedure);
 a:=$a$SELECT coalesce(jsonb_object_agg(task_key,completed),'{}') FROM public.gm_coach_progress WHERE campaign_id=c.id$a$;
 b:=$b$SELECT coalesce(jsonb_object_agg(task_key,completed AND (task_key NOT IN ('daily-review','daily-summary') OR (updated_at AT TIME ZONE c.timezone)::date=(now() AT TIME ZONE c.timezone)::date)),'{}') FROM public.gm_coach_progress WHERE campaign_id=c.id$b$;
 IF (length(s)-length(replace(s,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'S49 coach source drift';END IF;
 s:=replace(s,a,b);
 a:=$a$'participants',(SELECT count(*) FROM public.participations WHERE run_id=r.id)$a$;
 b:=$b$'timezone',c.timezone,'local_date',(now() AT TIME ZONE c.timezone)::date,'approved_today',(SELECT count(*) FROM public.submissions WHERE campaign_id=c.id AND run_id=r.id AND status='APPROVED' AND (decided_at AT TIME ZONE c.timezone)::date=(now() AT TIME ZONE c.timezone)::date),'participants',(SELECT count(*) FROM public.participations WHERE run_id=r.id)$b$;
 IF (length(s)-length(replace(s,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'S49 coach context drift';END IF;
 EXECUTE replace(s,a,b);
END $$;
-- Expose the existing operator switch, without opening access to settings or keys.
DO $$ DECLARE s text; a text:=$a$'provider',provider$a$; BEGIN
 s:=pg_get_functiondef('public.gm_s43_studio(uuid,uuid,uuid)'::regprocedure);
 IF (length(s)-length(replace(s,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'S49 studio source drift';END IF;
 EXECUTE replace(s,a,$b$'ai_enabled',coalesce((SELECT value='true'::jsonb FROM public.gm_platform_settings WHERE key='studio_enabled'),false),'provider',provider$b$);
END $$;
