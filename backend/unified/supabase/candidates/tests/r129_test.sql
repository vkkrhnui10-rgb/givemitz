-- R129: a corrected name, and the way back made by a group's guide (own group only).
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('00000000-0000-0000-0000-00000000a291','owner129@test',now()),('00000000-0000-0000-0000-00000000a292','guide129@test',now()),('00000000-0000-0000-0000-00000000a293','other129@test',now());
DO $t$
DECLARE O uuid:='00000000-0000-0000-0000-00000000a291'; W uuid:='00000000-0000-0000-0000-00000000a292'; X uuid:='00000000-0000-0000-0000-00000000a293'; c uuid; r uuid; g uuid; h uuid; p uuid; q uuid; j jsonb; k text;
BEGIN
 c:=public.gm_create_campaign_s39(O,'{"name":"R129 QA","org_kind":"youth","competition":"group","duration_hours":72,"start_mode":"now","groups":[{"name":"Tribe A","color":"sky"},{"name":"Tribe B","color":"sun"}],"tasks":[{"kind":"custom","title":"Deed","points":5,"repeat":"daily"}]}');
 r:=(public.gm_activate_free(O,c)->>'run_id')::uuid;
 SELECT id INTO g FROM public.campaign_groups WHERE campaign_id=c AND name='Tribe A'; SELECT id INTO h FROM public.campaign_groups WHERE campaign_id=c AND name='Tribe B';
 p:=public.gm_enroll(c,r,'Dnaa',g,repeat('a',64)); q:=public.gm_enroll(c,r,'Noa',h,repeat('b',64));
 j:=public.gm_r129_rename(O,c,p,'  Dana   Levi ');
 IF j->>'alias'<>'Dana Levi' OR (j->>'unchanged')::boolean OR (SELECT alias||group_id FROM public.participant_profiles WHERE id=p)<>'Dana Levi'||g THEN RAISE EXCEPTION 'rename: %',j; END IF;
 IF NOT (public.gm_r129_rename(O,c,p,'Dana Levi')->>'unchanged')::boolean OR (SELECT count(*) FROM public.audit_events WHERE campaign_id=c AND action='participant.renamed')<>1 THEN RAISE EXCEPTION 'audit'; END IF;
 FOREACH k IN ARRAY ARRAY['','   ',repeat('x',51),'a'||chr(8238)||'b'] LOOP
  BEGIN PERFORM public.gm_r129_rename(O,c,p,k); RAISE EXCEPTION 'a bad name passed'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 END LOOP;
 BEGIN PERFORM public.gm_r129_rename(X,c,p,'Zed'); RAISE EXCEPTION 'a stranger renamed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.gm_r129_rename(O,c,gen_random_uuid(),'Zed'); RAISE EXCEPTION 'nobody was renamed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 -- the guide of tribe A
 INSERT INTO public.gm_campaign_staff(campaign_id,user_id,role,group_id,permissions,active) VALUES(c,W,'guide',g,ARRAY['read','review'],true);
 IF (public.gm_r63_admin(W,c,'cards',jsonb_build_object('items',jsonb_build_array(jsonb_build_object('profile_id',p,'hash',repeat('c',64)))))->>'issued')::int<>1 THEN RAISE EXCEPTION 'card'; END IF;
 BEGIN PERFORM public.gm_r63_admin(W,c,'cards',jsonb_build_object('items',jsonb_build_array(jsonb_build_object('profile_id',q,'hash',repeat('d',64))))); RAISE EXCEPTION 'another tribe'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 FOREACH k IN ARRAY ARRAY['read','mark','bonus','manage'] LOOP
  BEGIN PERFORM public.gm_r63_scope(W,c,k); RAISE EXCEPTION 'the guide gained %',k; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 END LOOP;
 BEGIN PERFORM public.gm_r129_rename(W,c,p,'Zed'); RAISE EXCEPTION 'the guide renamed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 UPDATE public.gm_campaign_staff SET permissions=ARRAY['read'] WHERE campaign_id=c AND user_id=W;
 BEGIN PERFORM public.gm_r63_scope(W,c,'cards'); RAISE EXCEPTION 'without review'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF has_function_privilege('authenticated','public.gm_r129_rename(uuid,uuid,uuid,text)','EXECUTE') OR has_function_privilege('anon','public.gm_r129_rename(uuid,uuid,uuid,text)','EXECUTE') THEN RAISE EXCEPTION 'open'; END IF;
 RAISE NOTICE 'R129 PASS';
END $t$;
ROLLBACK;
\echo PASS
