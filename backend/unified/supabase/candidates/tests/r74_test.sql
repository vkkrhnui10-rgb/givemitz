-- Disposable-PG acceptance for R74 (daily wheel). Run after the full chain (R87 adds the "run is over" check, tested in r87_test.sql).
-- Prints PASS. Valid path: the owner (or a co-manager) saves a wheel; a student spins once a day and gets the slice's points once,
-- through gm_score_adjustments, written in the owner's name. Refusals: a guide or stranger cannot read or save the wheel; a wheel with
-- bad slices is refused; a wrong or malformed credential cannot spin; a spin while the wheel is off is refused; spinning again the
-- same day returns the same slice and pays nothing; no wheel function is executable by browser roles.
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('00000000-0000-0000-0000-0000000074a1','owner74@test',now()),('00000000-0000-0000-0000-0000000074a2','mgr74@test',now()),
 ('00000000-0000-0000-0000-0000000074a3','guide74@test',now()),('00000000-0000-0000-0000-0000000074a4','x74@test',now());
DO $t$
DECLARE O uuid:='00000000-0000-0000-0000-0000000074a1'; M uuid:='00000000-0000-0000-0000-0000000074a2'; G uuid:='00000000-0000-0000-0000-0000000074a3'; X uuid:='00000000-0000-0000-0000-0000000074a4';
 c uuid; r uuid; grpa uuid; pa uuid; j jsonb; j2 jsonb; ok boolean; u uuid; ha text:=repeat('a',64);
 good jsonb:='[{"label":"עשר","points":10},{"label":"עוד עשר","points":10}]';
BEGIN
 c:=public.gm_create_campaign_s39(O,'{"name":"R74 QA","org_kind":"youth","competition":"group","duration_hours":72,"start_mode":"now","groups":[{"name":"A","color":"sky"},{"name":"B","color":"sun"}],"tasks":[{"kind":"custom","title":"Ten","points":10,"repeat":"unlimited"}]}');
 SELECT id INTO grpa FROM public.campaign_groups WHERE campaign_id=c AND name='A';
 INSERT INTO public.gm_campaign_staff(campaign_id,user_id,role,group_id,permissions) VALUES (c,M,'manager',NULL,ARRAY['read','review']),(c,G,'guide',grpa,ARRAY['read','review']);
 r:=(public.gm_activate_free(O,c)->>'run_id')::uuid;
 pa:=public.gm_enroll_with_recovery(c,r,'אלפא',grpa,ha,repeat('d',64));

 -- who may read and save
 FOREACH u IN ARRAY ARRAY[G,X] LOOP
  ok:=false; BEGIN PERFORM public.gm_r74_get(u,c); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'read allowed for %',u; END IF;
  ok:=false; BEGIN PERFORM public.gm_r74_save(u,c,jsonb_build_object('enabled',true,'slices',good)); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'save allowed for %',u; END IF;
 END LOOP;
 -- bad wheels
 FOR j IN SELECT unnest(ARRAY['{"enabled":"yes"}'::jsonb, '{"enabled":true,"slices":[{"label":"x","points":1}]}',
   jsonb_build_object('enabled',true,'slices',(SELECT jsonb_agg(jsonb_build_object('label','x','points',1)) FROM generate_series(1,13))),
   '{"enabled":true,"slices":[{"label":"x","points":101},{"label":"y","points":1}]}', '{"enabled":true,"slices":[{"label":"x","points":-1},{"label":"y","points":1}]}',
   '{"enabled":true,"slices":[{"label":"x","points":1,"box":"z"},{"label":"y","points":1}]}', '{"enabled":true,"slices":[{"label":"   ","points":1},{"label":"y","points":1}]}',
   '{"enabled":true,"slices":[{"label":"שם ארוך מאוד מדי כאן","points":1},{"label":"y","points":1}]}']) LOOP
  ok:=false; BEGIN PERFORM public.gm_r74_save(O,c,j); EXCEPTION WHEN invalid_parameter_value THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'bad wheel saved: %',j; END IF;
 END LOOP;

 -- off: the student sees it off and cannot spin
 PERFORM public.gm_r74_save(O,c,jsonb_build_object('enabled',false,'slices',good));
 IF (public.gm_r74_state(c,r,pa,ha)->>'enabled')::boolean THEN RAISE EXCEPTION 'state on while off'; END IF;
 ok:=false; BEGIN PERFORM public.gm_r74_spin(c,r,pa,ha); EXCEPTION WHEN check_violation THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'spun while off'; END IF;
 -- the co-manager turns it on
 j:=public.gm_r74_save(M,c,jsonb_build_object('enabled',true,'slices',good));
 IF NOT (j->>'enabled')::boolean OR (j->>'spun_today')::int<>0 THEN RAISE EXCEPTION 'save result %',j; END IF;
 -- wrong and malformed credentials
 ok:=false; BEGIN PERFORM public.gm_r74_spin(c,r,pa,repeat('b',64)); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'wrong credential spun'; END IF;
 ok:=false; BEGIN PERFORM public.gm_r74_spin(c,r,pa,'abc'); EXCEPTION WHEN invalid_parameter_value THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'bad credential spun'; END IF;
 -- one spin a day, paid once
 j:=public.gm_r74_spin(c,r,pa,ha);
 IF (j->>'again')::boolean OR (j->>'points')::int<>10 THEN RAISE EXCEPTION 'first spin %',j; END IF;
 j2:=public.gm_r74_spin(c,r,pa,ha);
 IF NOT (j2->>'again')::boolean OR j2->>'slice'<>j->>'slice' THEN RAISE EXCEPTION 'second spin %',j2; END IF;
 IF (SELECT count(*) FROM public.gm_score_adjustments WHERE profile_id=pa AND reason LIKE 'גלגל מזל:%')<>1
  OR (SELECT delta FROM public.gm_score_adjustments WHERE profile_id=pa AND reason LIKE 'גלגל מזל:%')<>10
  OR (SELECT actor_id FROM public.gm_score_adjustments WHERE profile_id=pa AND reason LIKE 'גלגל מזל:%')<>O THEN RAISE EXCEPTION 'points paid wrong'; END IF;
 IF (public.gm_r74_state(c,r,pa,ha)->'mine'->>'points')::int<>10 OR (public.gm_r74_get(O,c)->>'spun_today')::int<>1 THEN RAISE EXCEPTION 'state after spin'; END IF;

 IF EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname LIKE 'gm\_r74\_%'
   AND (has_function_privilege('anon',p.oid,'EXECUTE') OR has_function_privilege('authenticated',p.oid,'EXECUTE'))) THEN RAISE EXCEPTION 'wheel functions open to browser roles'; END IF;
 IF has_table_privilege('authenticated','public.gm_r74_spins','SELECT') OR has_table_privilege('anon','public.gm_r74_wheel','SELECT') THEN RAISE EXCEPTION 'wheel tables open'; END IF;
 RAISE NOTICE 'R74 PASS';
END $t$;
ROLLBACK;
