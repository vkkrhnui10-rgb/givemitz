-- Enclose in BEGIN; ... ROLLBACK; run after R2 candidate DDL, never on production data.
INSERT INTO auth.users(id) VALUES('c5210000-0000-4000-8000-000000000001'),('c5210000-0000-4000-8000-000000000002');
SET LOCAL ROLE service_role;
DO $qa$
DECLARE o uuid:='c5210000-0000-4000-8000-000000000001'; f uuid:='c5210000-0000-4000-8000-000000000002'; c uuid; c2 uuid; request uuid:=gen_random_uuid(); q jsonb; r jsonb; u text; k text; h text:=repeat('a',64); host text:='https://media.example.invalid'; v int;
BEGIN
 c:=public.gm_create_campaign_s39(o,'{"name":"R2 QA","org_kind":"family","competition":"none","duration_hours":24,"start_mode":"now","tasks":[{"kind":"custom","title":"QA task","points":1,"repeat":"unlimited"}]}');
 c2:=public.gm_create_campaign_s39(f,'{"name":"R2 foreign QA","org_kind":"family","competition":"none","duration_hours":24,"start_mode":"now","tasks":[{"kind":"custom","title":"QA task","points":1,"repeat":"unlimited"}]}');
 BEGIN PERFORM public.gm_r2_media_reserve(f,c,request,'logo','image/png',100,h,host);RAISE EXCEPTION 'foreign reserve allowed' USING errcode='55000';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN PERFORM public.gm_r2_media_reserve(o,c,request,'logo','image/png',524289,h,host);RAISE EXCEPTION 'oversize allowed' USING errcode='55000';EXCEPTION WHEN invalid_parameter_value THEN NULL;END;
 q:=public.gm_r2_media_reserve(o,c,request,'logo','image/png',100,h,host); k:=q->>'key';u:=q->>'public_url';
 IF q->>'ready'<>'false' OR u<>host||'/'||k THEN RAISE EXCEPTION 'reserve mismatch';END IF;
 BEGIN PERFORM public.gm_s39_validate_media(c,'logo',u);RAISE EXCEPTION 'pending allowed' USING errcode='55000';EXCEPTION WHEN invalid_parameter_value THEN NULL;END;
 r:=public.gm_r2_media_reserve(o,c,request,'logo','image/png',100,h,host);IF r<>q THEN RAISE EXCEPTION 'retry changed key';END IF;
 BEGIN PERFORM public.gm_r2_media_reserve(o,c,request,'logo','image/png',100,repeat('b',64),host);RAISE EXCEPTION 'changed bytes accepted' USING errcode='55000';EXCEPTION WHEN unique_violation THEN NULL;END;
 BEGIN PERFORM public.gm_r2_media_commit(f,c,request,k,h);RAISE EXCEPTION 'foreign commit allowed' USING errcode='55000';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN PERFORM public.gm_r2_media_commit(o,c,request,k,repeat('b',64));RAISE EXCEPTION 'wrong hash allowed' USING errcode='55000';EXCEPTION WHEN invalid_parameter_value THEN NULL;END;
 r:=public.gm_r2_media_commit(o,c,request,k,h);IF r->>'public_url'<>u OR r->>'provider'<>'r2' THEN RAISE EXCEPTION 'commit mismatch';END IF;
 IF public.gm_s39_validate_media(c,'logo',u)<>u THEN RAISE EXCEPTION 'ready asset rejected';END IF;
 BEGIN PERFORM public.gm_s39_validate_media(c2,'logo',u);RAISE EXCEPTION 'cross campaign url allowed' USING errcode='55000';EXCEPTION WHEN invalid_parameter_value THEN NULL;END;
 BEGIN PERFORM public.gm_s39_validate_media(c,'cover',u);RAISE EXCEPTION 'wrong slot allowed' USING errcode='55000';EXCEPTION WHEN invalid_parameter_value THEN NULL;END;
 BEGIN PERFORM public.gm_s39_validate_media(c,'logo',u||'?fake');RAISE EXCEPTION 'arbitrary url allowed' USING errcode='55000';EXCEPTION WHEN invalid_parameter_value THEN NULL;END;
 v:=(public.gm_admin_campaign_record(o,c)->>'version')::int;
 q:=public.gm_update_campaign_s39(o,c,v,jsonb_build_object('logo_url',u));IF q->>'logo_url'<>u THEN RAISE EXCEPTION 'existing save contract mismatch: %',q;END IF;
 q:=public.gm_r2_media_reserve(o,c,request,'logo','image/png',100,h,host);IF q->>'ready'<>'true' OR q->>'key'<>k THEN RAISE EXCEPTION 'ready replay mismatch';END IF;
 IF has_function_privilege('anon','public.gm_r2_media_reserve(uuid,uuid,uuid,text,text,integer,text,text)','EXECUTE') OR has_function_privilege('authenticated','public.gm_r2_media_commit(uuid,uuid,uuid,text,text)','EXECUTE') OR has_table_privilege('anon','public.gm_r2_public_media','SELECT') OR has_table_privilege('authenticated','public.gm_r2_public_media','UPDATE') THEN RAISE EXCEPTION 'public privileges';END IF;
END $qa$;
RESET ROLE;
SELECT 'R2_DB_QA_PASS' result;
