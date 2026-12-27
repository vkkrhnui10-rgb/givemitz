-- R115: the wheel's last spins follow the campaign's name privacy.
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('00000000-0000-0000-0000-0000000075b1','owner74@test',now()),('00000000-0000-0000-0000-0000000075b2','mgr74@test',now()),
 ('00000000-0000-0000-0000-0000000075b3','guide74@test',now()),('00000000-0000-0000-0000-0000000075b4','x74@test',now());
DO $t$
DECLARE O uuid:='00000000-0000-0000-0000-0000000075b1'; M uuid:='00000000-0000-0000-0000-0000000075b2'; G uuid:='00000000-0000-0000-0000-0000000075b3'; X uuid:='00000000-0000-0000-0000-0000000075b4';
 c uuid; r uuid; grpa uuid; pa uuid; j jsonb; j2 jsonb; ok boolean; u uuid; ha text:=repeat('a',64);
 good jsonb:='[{"label":"עשר","points":10},{"label":"עוד עשר","points":10}]';
BEGIN
 c:=public.gm_create_campaign_s39(O,'{"name":"R115 QA","org_kind":"youth","competition":"group","duration_hours":72,"start_mode":"now","groups":[{"name":"A","color":"sky"},{"name":"B","color":"sun"}],"tasks":[{"kind":"custom","title":"Ten","points":10,"repeat":"unlimited"}]}');
 SELECT id INTO grpa FROM public.campaign_groups WHERE campaign_id=c AND name='A';
 INSERT INTO public.gm_campaign_staff(campaign_id,user_id,role,group_id,permissions) VALUES (c,M,'manager',NULL,ARRAY['read','review']),(c,G,'guide',grpa,ARRAY['read','review']);
 r:=(public.gm_activate_free(O,c)->>'run_id')::uuid;
 pa:=public.gm_enroll_with_recovery(c,r,'אלפא',grpa,ha,repeat('d',64));

 PERFORM public.gm_r74_save(O,c,'{"enabled":true,"slices":[{"label":"עשר","points":10},{"label":"עוד עשר","points":10}]}'::jsonb);
 PERFORM public.gm_r74_spin(c,r,pa,ha);
 FOR j IN SELECT unnest(ARRAY['["hidden","משתתף/ת"]','["initials","א."]','["full","אלפא"]']::jsonb[]) LOOP
  UPDATE public.campaigns SET name_privacy=j->>0 WHERE id=c;
  j2:=public.gm_r74_state(c,r,pa,ha);
  IF j2#>>'{recent,0,name}' IS DISTINCT FROM j->>1 THEN RAISE EXCEPTION 'privacy %: %',j->>0,j2->'recent'; END IF;
 END LOOP;
 UPDATE public.participant_profiles SET archived_at=now() WHERE id=pa;
 BEGIN j2:=public.gm_r74_state(c,r,pa,ha); IF jsonb_array_length(j2->'recent')<>0 THEN RAISE EXCEPTION 'removed person listed'; END IF;
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 RAISE NOTICE 'PASS';
END $t$;
ROLLBACK;
\echo PASS
