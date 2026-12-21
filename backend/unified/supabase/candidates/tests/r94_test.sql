-- Disposable-PG acceptance for R94 (finish 3, L20: the school settings audit keeps only the three checked fields).
-- Fails without R94: the whole request body, extra keys included, is written to audit_events.
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('00000000-0000-0000-0000-0000000094a1','owner94@test',now()),('00000000-0000-0000-0000-0000000094a2','x94@test',now());
DO $t$
DECLARE O uuid:='00000000-0000-0000-0000-0000000094a1'; X uuid:='00000000-0000-0000-0000-0000000094a2'; c uuid; m jsonb; ok boolean;
BEGIN
 c:=public.gm_create_campaign_s39(O,'{"name":"R94 QA","org_kind":"school","competition":"group","duration_hours":72,"start_mode":"now","groups":[{"name":"א1","color":"sky"},{"name":"ב2","color":"sun"}],"tasks":[{"kind":"custom","title":"שיעור","points":5,"repeat":"daily"}]}');
 PERFORM public.gm_r63_admin(O,c,'settings',jsonb_build_object('bonus_student_daily',10,'bonus_teacher_daily',5,'undo_minutes',15,'pad',repeat('x',10000),'note','private'));
 SELECT metadata INTO m FROM public.audit_events WHERE campaign_id=c AND action='school.settings' ORDER BY created_at DESC LIMIT 1;
 IF m IS NULL THEN RAISE EXCEPTION 'no settings audit row'; END IF;
 IF m ? 'pad' OR m ? 'note' OR octet_length(m::text)>200 THEN RAISE EXCEPTION 'L20: settings audit keeps the whole body (% bytes)',octet_length(m::text); END IF;
 IF m<>'{"bonus_student_daily":10,"bonus_teacher_daily":5,"undo_minutes":15}'::jsonb THEN RAISE EXCEPTION 'L20: audit fields %',m; END IF;
 -- the settings themselves are still saved, and a stranger is still refused
 IF (SELECT bonus_student_daily FROM public.gm_r63_settings WHERE campaign_id=c)<>10 THEN RAISE EXCEPTION 'settings not saved'; END IF;
 ok:=false; BEGIN PERFORM public.gm_r63_admin(X,c,'settings','{"bonus_student_daily":1,"bonus_teacher_daily":1,"undo_minutes":1}'); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'stranger changed settings'; END IF;
 RAISE NOTICE 'R94 PASS';
END $t$;
ROLLBACK;
