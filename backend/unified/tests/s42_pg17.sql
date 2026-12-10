-- Execute after expansion SQL inside a transaction, always ROLLBACK.
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('c42a0000-0000-4000-8000-000000000001','owner@example.invalid',now()),('c42a0000-0000-4000-8000-000000000002','guide@example.invalid',now()),('c42a0000-0000-4000-8000-000000000003','foreign@example.invalid',now());
INSERT INTO public.gm_platform_operators(user_id) VALUES ('c42a0000-0000-4000-8000-000000000003');
SET LOCAL ROLE service_role;
DO $$ DECLARE o uuid:='c42a0000-0000-4000-8000-000000000001'; a uuid:='c42a0000-0000-4000-8000-000000000002'; f uuid:='c42a0000-0000-4000-8000-000000000003'; c uuid;r uuid;ga uuid;gb uuid;m uuid;pa uuid;pb uuid;sa uuid;sb uuid;h text:=repeat('a',64);q jsonb;
BEGIN
 c:=public.gm_create_campaign_s39(o,'{"name":"S42 QA","org_kind":"youth","competition":"group","duration_hours":24,"start_mode":"now","groups":[{"name":"A","color":"sky"},{"name":"B","color":"sun"}],"tasks":[{"kind":"custom","title":"QA task","points":1,"repeat":"unlimited"}]}');
 SELECT id INTO ga FROM public.campaign_groups WHERE campaign_id=c AND name='A'; SELECT id INTO gb FROM public.campaign_groups WHERE campaign_id=c AND name='B';SELECT id INTO m FROM public.missions WHERE campaign_id=c;
 PERFORM public.gm_s42_team(o,'invite',c,jsonb_build_object('email','guide@example.invalid','role','guide','group_id',ga,'permissions',jsonb_build_array('read','review','studio'),'token_hash',h));
 BEGIN PERFORM public.gm_s42_team(f,'accept',NULL,jsonb_build_object('token_hash',h));RAISE EXCEPTION 'wrong email accepted' USING errcode='55000';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 PERFORM public.gm_s42_team(a,'accept',NULL,jsonb_build_object('token_hash',h));
 BEGIN PERFORM public.gm_s42_team(a,'accept',NULL,jsonb_build_object('token_hash',h));RAISE EXCEPTION 'replay accepted' USING errcode='55000';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 r:=(public.gm_activate_free(o,c)->>'run_id')::uuid;
 pa:=public.gm_enroll_with_recovery(c,r,'QA A',ga,repeat('b',64),repeat('c',64));pb:=public.gm_enroll_with_recovery(c,r,'QA B',gb,repeat('d',64),repeat('e',64));
 sa:=public.gm_submit(c,r,m,pa,repeat('b',64),gen_random_uuid(),1,'{"quantity":1}');sb:=public.gm_submit(c,r,m,pb,repeat('d',64),gen_random_uuid(),1,'{"quantity":1}');
 q:=public.gm_s42_queue(a,c,NULL,NULL);IF jsonb_array_length(q)<>1 OR q->0->>'id'<>sa::text THEN RAISE EXCEPTION 'scope leak' USING errcode='55000';END IF;
 BEGIN PERFORM public.gm_approve(a,sb);RAISE EXCEPTION 'foreign group approved' USING errcode='55000';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 PERFORM public.gm_approve(a,sa);IF (SELECT decided_by FROM public.submissions WHERE id=sa)<>a OR (SELECT count(*) FROM public.score_ledger WHERE submission_id=sa)<>1 THEN RAISE EXCEPTION 'wrong actor or ledger' USING errcode='55000';END IF;
 BEGIN PERFORM public.gm_s42_control(o,'overview','{}');RAISE EXCEPTION 'owner elevated' USING errcode='55000';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 PERFORM public.gm_s42_control(f,'setting','{"key":"studio_enabled","value":true}');PERFORM public.gm_s42_control(f,'setting','{"key":"studio_campaign_limit","value":1}');
 q:=public.gm_s43_studio(a,c,gen_random_uuid());IF q->>'group_scoped'<>'true' OR q->>'participants'<>'1' OR q->>'goal' IS NOT NULL THEN RAISE EXCEPTION 'studio scope leak' USING errcode='55000';END IF;
 BEGIN PERFORM public.gm_s43_studio(o,c,gen_random_uuid());RAISE EXCEPTION 'quota bypass' USING errcode='55000';EXCEPTION WHEN check_violation THEN NULL;END;
 PERFORM public.gm_s42_coach(o,c,'team',true);IF public.gm_s42_coach(o,c,NULL,NULL)->'completed'->>'team'<>'true' THEN RAISE EXCEPTION 'checklist not saved' USING errcode='55000';END IF;
 PERFORM public.gm_s42_team(o,'revoke',c,jsonb_build_object('user_id',a));BEGIN PERFORM public.gm_s42_queue(a,c,NULL,NULL);RAISE EXCEPTION 'revoked access' USING errcode='55000';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 IF EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname LIKE 'gm_s4%' AND (has_function_privilege('anon',p.oid,'EXECUTE') OR has_function_privilege('authenticated',p.oid,'EXECUTE'))) THEN RAISE EXCEPTION 'public RPC' USING errcode='55000';END IF;
END $$;
RESET ROLE;
SELECT 'S42_TEAM_CONTROL_STUDIO_PASS' result;
