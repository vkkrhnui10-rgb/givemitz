-- Run ONLY against disposable PG17 with baseline and candidate installed. Rolls back fixtures.
\set ON_ERROR_STOP on
BEGIN;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES
 ('c5310000-0000-4000-8000-000000000001','owner53@example.invalid',now()),
 ('c5310000-0000-4000-8000-000000000002','guide53@example.invalid',now()),
 ('c5310000-0000-4000-8000-000000000003','foreign53@example.invalid',now());
SET LOCAL ROLE service_role;
DO $qa$
DECLARE o uuid:='c5310000-0000-4000-8000-000000000001';g uuid:='c5310000-0000-4000-8000-000000000002';f uuid:='c5310000-0000-4000-8000-000000000003';c uuid;r uuid;m uuid;ga uuid;gb uuid;pa uuid;pb uuid;req uuid:=gen_random_uuid();req2 uuid:=gen_random_uuid();e uuid;s uuid;other uuid;h text:=repeat('a',64);tok text:=repeat('b',64);q jsonb;snap jsonb;v integer;
BEGIN
 c:=public.gm_create_campaign_s39(o,'{"name":"R3 QA","org_kind":"youth","competition":"group","duration_hours":24,"start_mode":"now","groups":[{"name":"A","color":"sky"},{"name":"B","color":"sun"}],"tasks":[{"kind":"custom","title":"QA task","points":1,"repeat":"unlimited"}]}');
 SELECT id INTO ga FROM public.campaign_groups WHERE campaign_id=c AND name='A';SELECT id INTO gb FROM public.campaign_groups WHERE campaign_id=c AND name='B';SELECT id,version INTO m,v FROM public.missions WHERE campaign_id=c;
 IF (SELECT proof_mode FROM public.missions WHERE id=m)<>'NONE' THEN RAISE EXCEPTION 'legacy default failed'; END IF;
 q:=public.gm_save_mission_s39(o,c,m,v,'{"proof_mode":"REQUIRED"}');IF (q->>'version')::int<>v+1 THEN RAISE EXCEPTION 'version not incremented';END IF;
 PERFORM public.gm_s42_team(o,'invite',c,jsonb_build_object('email','guide53@example.invalid','role','guide','group_id',ga,'permissions',jsonb_build_array('read','review'),'token_hash',repeat('c',64)));PERFORM public.gm_s42_team(g,'accept',NULL,jsonb_build_object('token_hash',repeat('c',64)));
 r:=(public.gm_activate_free(o,c)->>'run_id')::uuid;pa:=public.gm_enroll_with_recovery(c,r,'QA A',ga,tok,repeat('d',64));pb:=public.gm_enroll_with_recovery(c,r,'QA B',gb,repeat('e',64),repeat('f',64));
 BEGIN PERFORM public.gm_submit(c,r,m,pa,tok,req,1,'{"quantity":1}');RAISE EXCEPTION 'missing proof allowed' USING errcode='55000';EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM public.gm_proof_reserve(c,r,m,pb,tok,req,h,100);RAISE EXCEPTION 'foreign credential allowed' USING errcode='55000';EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 q:=public.gm_proof_reserve(c,r,m,pa,tok,req,h,100);e:=(q->>'id')::uuid;
 IF q->>'ready'<>'false' THEN RAISE EXCEPTION 'reservation already ready';END IF;
 BEGIN PERFORM public.gm_submit(c,r,m,pa,tok,req,1,'{"quantity":1}');RAISE EXCEPTION 'uncommitted proof allowed' USING errcode='55000';EXCEPTION WHEN unique_violation THEN NULL;END;
 BEGIN PERFORM public.gm_proof_reserve(c,r,m,pa,tok,req,repeat('0',64),100);RAISE EXCEPTION 'changed bytes allowed' USING errcode='55000';EXCEPTION WHEN unique_violation THEN NULL;END;
 IF NOT public.gm_proof_commit(e,pa,tok,h) THEN RAISE EXCEPTION 'commit missing';END IF;
 s:=public.gm_submit(c,r,m,pa,tok,req,1,'{"quantity":1}');
 IF s<>public.gm_submit(c,r,m,pa,tok,req,1,'{"quantity":1}') OR (SELECT state FROM public.gm_private_proofs WHERE id=e)<>'ATTACHED' OR EXISTS(SELECT 1 FROM public.score_ledger WHERE submission_id=s) THEN RAISE EXCEPTION 'attachment/retry/scoring incorrect';END IF;
 IF public.gm_proof_read(g,c,s)->>'hash'<>h THEN RAISE EXCEPTION 'authorized guide denied';END IF;
 BEGIN PERFORM public.gm_proof_read(f,c,s);RAISE EXCEPTION 'foreign read allowed' USING errcode='55000';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN PERFORM public.gm_proof_delete(o,c,e,false);RAISE EXCEPTION 'pending proof deleted' USING errcode='55000';EXCEPTION WHEN unique_violation THEN NULL;END;
 q:=public.gm_admin_submission_queue(o,c,'PENDING',NULL,NULL,20);IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(q->'submissions') x WHERE x->>'id'=s::text AND x->>'has_proof'='true') THEN RAISE EXCEPTION 'missing queue flag';END IF;
 PERFORM public.gm_admin_assign_group(o,c,pa,gb);
 BEGIN PERFORM public.gm_proof_read(g,c,s);RAISE EXCEPTION 'old group read allowed' USING errcode='55000';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 PERFORM public.gm_approve(o,s);IF (SELECT count(*) FROM public.score_ledger WHERE submission_id=s)<>1 THEN RAISE EXCEPTION 'score ledger mismatch';END IF;
 snap:=public.gm_public_snapshot_payload_v2(c);IF snap::text LIKE '%proofs/%' OR snap::text LIKE '%'||h||'%' OR snap::text LIKE '%'||e::text||'%' OR snap::text NOT LIKE '%REQUIRED%' THEN RAISE EXCEPTION 'snapshot boundary failure';END IF;
 q:=public.gm_proof_delete(o,c,e,false);IF q->>'deleted'<>'false' THEN RAISE EXCEPTION 'deletion reservation incorrect';END IF;
 BEGIN PERFORM public.gm_proof_read(o,c,s);RAISE EXCEPTION 'deleting proof readable' USING errcode='55000';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 -- Synthetic provider acknowledgment: the Edge test separately checks DELETE/404.
 IF public.gm_proof_delete(o,c,e,true)->>'deleted'<>'true' THEN RAISE EXCEPTION 'deletion tombstone missing';END IF;
 IF has_table_privilege('anon','public.gm_private_proofs','SELECT') OR has_function_privilege('authenticated','public.gm_proof_read(uuid,uuid,uuid)','EXECUTE') THEN RAISE EXCEPTION 'direct access allowed';END IF;
END $qa$;
RESET ROLE;
SELECT 'R3_DB_QA_PASS' AS result;
ROLLBACK;
