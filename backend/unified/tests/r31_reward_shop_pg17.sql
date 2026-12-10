-- DISPOSABLE PG17 only; after base migrations and the revised R30/R31 candidate.
-- No external IO; all synthetic data rolled back. Not executed in R31 container.
BEGIN;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('c3100000-0000-4000-8000-000000000001','r31owner@example.invalid',now());
SET LOCAL ROLE service_role;
DO $$ DECLARE o uuid:='c3100000-0000-4000-8000-000000000001';c uuid;r uuid;p uuid;i uuid:=gen_random_uuid();q uuid:=gen_random_uuid();q2 uuid:=gen_random_uuid();a jsonb; b jsonb;oid uuid;fields jsonb;
BEGIN
 c:=public.gm_create_campaign_s39(o,'{"name":"R31 QA","org_kind":"community","competition":"none","duration_hours":72,"start_mode":"now","tasks":[{"kind":"custom","title":"QA task","points":1,"repeat":"unlimited"}]}');
 r:=(public.gm_activate_free(o,c)->>'run_id')::uuid;
 p:=public.gm_enroll_with_recovery(c,r,'QA A',NULL,repeat('a',64),repeat('b',64));
 PERFORM public.gm_adjust_score(o,c,r,p,gen_random_uuid(),100,'QA award');
 PERFORM public.gm_r30_owner(o,c,'toggle','{"enabled":true,"version":0}');
 fields:=jsonb_build_object('id',i,'name','QA prize','description','','points',40,'stock',2,'active',true,'version',0,'per_profile_limit',1);
 a:=public.gm_r30_owner(o,c,'save-item',fields);
 IF a->'items'->0->>'per_profile_limit'<>'1' THEN RAISE EXCEPTION 'Missing item cap' USING errcode='55000';END IF;
 BEGIN PERFORM public.gm_r30_owner(o,c,'save-item',fields||jsonb_build_object('version',1,'image_request_id',gen_random_uuid()));RAISE EXCEPTION 'Unregistered media accepted' USING errcode='55000';EXCEPTION WHEN check_violation THEN NULL;END;
 a:=public.gm_r30_participant(c,r,p,repeat('a',64),'buy',i,1,q);oid:=(a->>'order_id')::uuid;
 b:=public.gm_r30_participant(c,r,p,repeat('a',64),'buy',i,1,q);
 IF b->>'order_id'<>oid::text OR b->>'replayed'<>'true' THEN RAISE EXCEPTION 'Retry failed' USING errcode='55000';END IF;
 BEGIN PERFORM public.gm_r30_participant(c,r,p,repeat('a',64),'buy',i,1,q2);RAISE EXCEPTION 'Item cap bypass' USING errcode='55000';EXCEPTION WHEN check_violation THEN NULL;END;
 PERFORM public.gm_adjust_score(o,c,r,p,gen_random_uuid(),-80,'QA correction');
 BEGIN PERFORM public.gm_r30_owner(o,c,'resolve',jsonb_build_object('order_id',oid,'state','FULFILLED'));RAISE EXCEPTION 'Deficit fulfillment allowed' USING errcode='55000';EXCEPTION WHEN check_violation THEN NULL;END;
 PERFORM public.gm_r30_owner(o,c,'resolve',jsonb_build_object('order_id',oid,'state','CANCELLED'));
 PERFORM public.gm_adjust_score(o,c,r,p,gen_random_uuid(),80,'QA restore points');
 b:=public.gm_r30_participant(c,r,p,repeat('a',64),'buy',i,1,q2);
 IF b->'wallet'->>'available'<>'60' OR b->'wallet'->>'earned'<>'100' THEN RAISE EXCEPTION 'Wallet mismatch' USING errcode='55000';END IF;
 PERFORM public.gm_r30_owner(o,c,'resolve',jsonb_build_object('order_id',b->>'order_id','state','FULFILLED'));
 IF (SELECT sum(amount) FROM public.gm_effective_score_ledger WHERE run_id=r AND profile_id=p)<>100 THEN RAISE EXCEPTION 'Ranking changed' USING errcode='55000';END IF;
END $$;
RESET ROLE;
ROLLBACK;
