-- Synthetic QA; run inside BEGIN/ROLLBACK only. No external OAuth client is registered.
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('c50a0000-0000-4000-8000-000000000001','owner50@example.invalid',now()),('c50a0000-0000-4000-8000-000000000002','guide50@example.invalid',now()),('c50a0000-0000-4000-8000-000000000003','other50@example.invalid',now());
INSERT INTO auth.oauth_clients(id,registration_type,redirect_uris,grant_types,client_name,client_type,token_endpoint_auth_method) VALUES('c50b0000-0000-4000-8000-000000000001','manual','https://example.invalid/callback','authorization_code','S50 synthetic','public','none');
INSERT INTO auth.sessions(id,user_id,oauth_client_id,not_after) VALUES ('c50c0000-0000-4000-8000-000000000001','c50a0000-0000-4000-8000-000000000001','c50b0000-0000-4000-8000-000000000001',now()+interval '1 hour'),('c50c0000-0000-4000-8000-000000000002','c50a0000-0000-4000-8000-000000000002','c50b0000-0000-4000-8000-000000000001',now()+interval '1 hour'),('c50c0000-0000-4000-8000-000000000003','c50a0000-0000-4000-8000-000000000003',NULL,now()+interval '1 hour');
INSERT INTO auth.oauth_consents(id,user_id,client_id,scopes) VALUES('c50d0000-0000-4000-8000-000000000001','c50a0000-0000-4000-8000-000000000001','c50b0000-0000-4000-8000-000000000001','openid'),('c50d0000-0000-4000-8000-000000000002','c50a0000-0000-4000-8000-000000000002','c50b0000-0000-4000-8000-000000000001','openid');
SET LOCAL ROLE service_role;
DO $$ DECLARE o uuid:='c50a0000-0000-4000-8000-000000000001';g uuid:='c50a0000-0000-4000-8000-000000000002';f uuid:='c50a0000-0000-4000-8000-000000000003';cl uuid:='c50b0000-0000-4000-8000-000000000001';os uuid:='c50c0000-0000-4000-8000-000000000001';gs uuid:='c50c0000-0000-4000-8000-000000000002';fs uuid:='c50c0000-0000-4000-8000-000000000003';c uuid;other uuid;r uuid;ga uuid;gb uuid;m uuid;pa uuid;pb uuid;sa uuid;sb uuid;q jsonb;
BEGIN
 c:=public.gm_create_campaign_s39(o,'{"name":"S50 QA","org_kind":"youth","competition":"group","duration_hours":24,"start_mode":"now","groups":[{"name":"A","color":"sky"},{"name":"B","color":"sun"}],"tasks":[{"kind":"custom","title":"QA task","points":1,"repeat":"unlimited"}]}');
 other:=public.gm_create_campaign_s39(f,'{"name":"Foreign QA","org_kind":"school","competition":"none","duration_hours":24,"start_mode":"now","tasks":[{"kind":"custom","title":"QA task","points":1,"repeat":"unlimited"}]}');
 SELECT id INTO ga FROM public.campaign_groups WHERE campaign_id=c AND name='A'; SELECT id INTO gb FROM public.campaign_groups WHERE campaign_id=c AND name='B'; SELECT id INTO m FROM public.missions WHERE campaign_id=c;
 PERFORM public.gm_s42_team(o,'invite',c,jsonb_build_object('email','guide50@example.invalid','role','guide','group_id',ga,'permissions',jsonb_build_array('read','studio'),'token_hash',repeat('a',64))); PERFORM public.gm_s42_team(g,'accept',NULL,jsonb_build_object('token_hash',repeat('a',64)));
 r:=(public.gm_activate_free(o,c)->>'run_id')::uuid;pa:=public.gm_enroll_with_recovery(c,r,'Private A',ga,repeat('b',64),repeat('c',64));pb:=public.gm_enroll_with_recovery(c,r,'Private B',gb,repeat('d',64),repeat('e',64));
 sa:=public.gm_submit(c,r,m,pa,repeat('b',64),gen_random_uuid(),1,'{"quantity":1}');sb:=public.gm_submit(c,r,m,pb,repeat('d',64),gen_random_uuid(),2,'{"quantity":2}');PERFORM public.gm_approve(o,sa);PERFORM public.gm_approve(o,sb);
 q:=public.gm_s50_mcp_read(g,cl,gs,'list',NULL);IF jsonb_array_length(q)<>1 OR q->0->>'id'<>c::text THEN RAISE EXCEPTION 'list leak';END IF;
 q:=public.gm_s50_mcp_read(g,cl,gs,'summary',c);IF q->>'participants'<>'1' OR q->>'group_scoped'<>'true' OR q->>'points'<>'1' OR q::text LIKE '%Private%' THEN RAISE EXCEPTION 'group aggregate mismatch: %',q; END IF;
 q:=public.gm_s50_mcp_read(o,cl,os,'summary',c);IF q->>'participants'<>'2' OR q->>'points'<>'3' THEN RAISE EXCEPTION 'owner aggregate mismatch'; END IF;
 q:=public.gm_s50_mcp_read(g,cl,gs,'draft',c);IF q->>'participants'<>'1' OR q->>'goal' IS NOT NULL OR q ? 'provider' OR q::text LIKE '%Private%' THEN RAISE EXCEPTION 'draft leakage'; END IF;
 BEGIN PERFORM public.gm_s50_mcp_read(g,cl,gs,'summary',other);RAISE EXCEPTION 'foreign access' USING errcode='55000';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN PERFORM public.gm_s50_mcp_read(g,cl,os,'list',NULL);RAISE EXCEPTION 'swapped session' USING errcode='55000';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN PERFORM public.gm_s50_mcp_read(f,cl,fs,'list',NULL);RAISE EXCEPTION 'browser session allowed' USING errcode='55000';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN PERFORM public.gm_s50_mcp_read(o,cl,os,'delete',c);RAISE EXCEPTION 'write allowed' USING errcode='55000';EXCEPTION WHEN invalid_parameter_value THEN NULL;END;
 PERFORM public.gm_s42_team(o,'revoke',c,jsonb_build_object('user_id',g));BEGIN PERFORM public.gm_s50_mcp_read(g,cl,gs,'summary',c);RAISE EXCEPTION 'revoked staff access' USING errcode='55000';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $$;
RESET ROLE;
UPDATE auth.oauth_consents SET revoked_at=clock_timestamp() WHERE id='c50d0000-0000-4000-8000-000000000001';
SET LOCAL ROLE service_role;
DO $$ BEGIN
 BEGIN PERFORM public.gm_s50_mcp_read('c50a0000-0000-4000-8000-000000000001','c50b0000-0000-4000-8000-000000000001','c50c0000-0000-4000-8000-000000000001','list',NULL);RAISE EXCEPTION 'revoked consent allowed' USING errcode='55000';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 IF has_function_privilege('anon','public.gm_s50_mcp_read(uuid,uuid,uuid,text,uuid)','EXECUTE') OR has_function_privilege('authenticated','public.gm_s50_mcp_read(uuid,uuid,uuid,text,uuid)','EXECUTE') OR has_schema_privilege('authenticated','gm_internal','USAGE') THEN RAISE EXCEPTION 'public exposure';END IF;
END $$;
RESET ROLE;
