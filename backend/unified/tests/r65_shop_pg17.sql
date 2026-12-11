-- R65 reward shop categories. DISPOSABLE PG16/17 only, after base migrations and every candidate through R65.
-- Synthetic data, rolled back. Prints R65_DB_QA_PASS.
BEGIN;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('c6500000-0000-4000-8000-000000000001','r65owner@example.invalid',now()),('c6500000-0000-4000-8000-000000000002','r65other@example.invalid',now());
SET LOCAL ROLE service_role;
DO $$ DECLARE o uuid:='c6500000-0000-4000-8000-000000000001';x uuid:='c6500000-0000-4000-8000-000000000002';c uuid;r uuid;p uuid;i uuid:=gen_random_uuid();j uuid:=gen_random_uuid();q uuid:=gen_random_uuid();a jsonb;b jsonb;fields jsonb;
BEGIN
 c:=public.gm_create_campaign_s39(o,'{"name":"R65 QA","org_kind":"community","competition":"none","duration_hours":72,"start_mode":"now","tasks":[{"kind":"custom","title":"QA task","points":1,"repeat":"unlimited"}]}');
 r:=(public.gm_activate_free(o,c)->>'run_id')::uuid;
 p:=public.gm_enroll_with_recovery(c,r,'QA A',NULL,repeat('a',64),repeat('b',64));
 PERFORM public.gm_adjust_score(o,c,r,p,gen_random_uuid(),100,'QA award');
 -- catalog before setup and toggle both say the server stores categories
 a:=public.gm_r30_owner(o,c,'catalog','{}');
 IF a->>'categories'<>'true' OR a->>'version'<>'0' THEN RAISE EXCEPTION 'R65: catalog flag missing' USING errcode='55000';END IF;
 a:=public.gm_r30_owner(o,c,'toggle','{"enabled":true,"version":0}');
 IF a->>'categories'<>'true' THEN RAISE EXCEPTION 'R65: toggle flag missing' USING errcode='55000';END IF;
 -- create with a category
 fields:=jsonb_build_object('id',i,'name','QA prize','description','','points',40,'stock',3,'active',true,'version',0,'per_profile_limit',2,'category','treat');
 a:=public.gm_r30_owner(o,c,'save-item',fields);
 IF a->'items'->0->>'category'<>'treat' THEN RAISE EXCEPTION 'R65: category not stored' USING errcode='55000';END IF;
 -- create without a category: null
 a:=public.gm_r30_owner(o,c,'save-item',jsonb_build_object('id',j,'name','QA plain','description','','points',10,'stock',1,'active',false,'version',0));
 IF (SELECT category FROM public.gm_r30_items WHERE id=j) IS NOT NULL THEN RAISE EXCEPTION 'R65: default category not null' USING errcode='55000';END IF;
 -- edit without the key keeps it (and keeps the per-profile limit, R31 rule)
 a:=public.gm_r30_owner(o,c,'save-item',(fields-'category'-'per_profile_limit')||jsonb_build_object('version',1,'points',45));
 IF (SELECT category FROM public.gm_r30_items WHERE id=i)<>'treat' OR (SELECT per_profile_limit FROM public.gm_r30_items WHERE id=i)<>2 THEN RAISE EXCEPTION 'R65: omitted category not preserved' USING errcode='55000';END IF;
 -- invalid values are refused (22023), nothing changes
 BEGIN PERFORM public.gm_r30_owner(o,c,'save-item',fields||jsonb_build_object('version',2,'category','weapons'));RAISE EXCEPTION 'R65: unknown category accepted' USING errcode='55000';EXCEPTION WHEN invalid_parameter_value THEN NULL;END;
 BEGIN PERFORM public.gm_r30_owner(o,c,'save-item',fields||jsonb_build_object('version',2,'category',7));RAISE EXCEPTION 'R65: numeric category accepted' USING errcode='55000';EXCEPTION WHEN invalid_parameter_value THEN NULL;END;
 BEGIN PERFORM public.gm_r30_owner(o,c,'save-item',fields||jsonb_build_object('version',2,'category','<b>x</b>'));RAISE EXCEPTION 'R65: markup category accepted' USING errcode='55000';EXCEPTION WHEN invalid_parameter_value THEN NULL;END;
 IF (SELECT version FROM public.gm_r30_items WHERE id=i)<>2 THEN RAISE EXCEPTION 'R65: refused save changed the item' USING errcode='55000';END IF;
 -- the table itself refuses a key outside the list
 BEGIN UPDATE public.gm_r30_items SET category='other' WHERE id=i;RAISE EXCEPTION 'R65: table check missing' USING errcode='55000';EXCEPTION WHEN check_violation THEN NULL;END;
 -- another owner cannot write
 BEGIN PERFORM public.gm_r30_owner(x,c,'save-item',fields||jsonb_build_object('version',2,'category','book'));RAISE EXCEPTION 'R65: foreign owner wrote' USING errcode='55000';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 -- participant view: active items only, with their category; R30/R31 purchase rules unchanged
 a:=public.gm_r30_participant(c,r,p,repeat('a',64),'view',NULL,NULL,NULL);
 IF jsonb_array_length(a->'items')<>1 OR a->'items'->0->>'category'<>'treat' OR a->'items'->0->>'id'<>i::text THEN RAISE EXCEPTION 'R65: participant view' USING errcode='55000';END IF;
 b:=public.gm_r30_participant(c,r,p,repeat('a',64),'buy',i,2,q);
 IF b->'wallet'->>'available'<>'55' OR b->>'replayed'<>'false' THEN RAISE EXCEPTION 'R65: purchase changed' USING errcode='55000';END IF;
 b:=public.gm_r30_participant(c,r,p,repeat('a',64),'buy',i,2,q);
 IF b->>'replayed'<>'true' OR b->'wallet'->>'available'<>'55' THEN RAISE EXCEPTION 'R65: replay changed' USING errcode='55000';END IF;
 -- a category change bumps the version (price-change rule: the old version can no longer be bought)
 a:=public.gm_r30_owner(o,c,'save-item',fields||jsonb_build_object('version',2,'points',45,'category','book'));
 IF a->'items'->((SELECT CASE WHEN i<j THEN 0 ELSE 1 END))->>'category'<>'book' THEN RAISE EXCEPTION 'R65: category edit' USING errcode='55000';END IF;
 BEGIN PERFORM public.gm_r30_participant(c,r,p,repeat('a',64),'buy',i,2,gen_random_uuid());RAISE EXCEPTION 'R65: stale version bought' USING errcode='55000';EXCEPTION WHEN check_violation THEN NULL;END;
 -- explicit null clears it
 a:=public.gm_r30_owner(o,c,'save-item',fields||jsonb_build_object('version',3,'points',45,'category',NULL));
 IF (SELECT category FROM public.gm_r30_items WHERE id=i) IS NOT NULL THEN RAISE EXCEPTION 'R65: null did not clear' USING errcode='55000';END IF;
 -- spending never lowers ranking
 IF (SELECT sum(amount) FROM public.gm_effective_score_ledger WHERE run_id=r AND profile_id=p)<>100 THEN RAISE EXCEPTION 'R65: ranking changed' USING errcode='55000';END IF;
END $$;
RESET ROLE;
DO $$ BEGIN
 IF has_function_privilege('anon','public.gm_r30_owner(uuid,uuid,text,jsonb)','EXECUTE') OR has_function_privilege('authenticated','public.gm_r30_catalog(uuid,boolean)','EXECUTE') THEN RAISE EXCEPTION 'R65: grants' USING errcode='55000';END IF;
 RAISE NOTICE 'R65_DB_QA_PASS';
END $$;
SELECT 'R65_DB_QA_PASS';
ROLLBACK;
