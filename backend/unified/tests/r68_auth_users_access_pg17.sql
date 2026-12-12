-- R68 (auth.users access from service_role paths). DISPOSABLE PG ONLY, after all base migrations and candidates through
-- R68, on a harness with Supabase-like grants (service_role has NO privilege on auth tables). Rolled back.
-- Calls, as service_role (what the Edge functions use), every path that used to read auth.users directly and failed with
-- 42501 on staging: R35 create-campaign, R57 template save / template from campaign, R60 operator customers / customer.
-- Asserts they succeed with the same results, still refuse an unknown owner, and that service_role still cannot read
-- auth.users itself and anon/authenticated cannot call the R68 helpers.
\set ON_ERROR_STOP on
BEGIN;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES
 ('c6800000-0000-4000-8000-000000000001','r68owner@example.invalid',now()),
 ('c6800000-0000-4000-8000-000000000002','r68operator@example.invalid',now());
INSERT INTO public.gm_platform_operators(user_id,active) VALUES ('c6800000-0000-4000-8000-000000000002',true);
SET LOCAL ROLE service_role;
DO $qa$ DECLARE o uuid:='c6800000-0000-4000-8000-000000000001'; op uuid:='c6800000-0000-4000-8000-000000000002';
 ghost uuid:='c6800000-0000-4000-8000-0000000000ff'; q uuid:=gen_random_uuid(); c uuid; org uuid; j jsonb; it jsonb; tpl uuid:=gen_random_uuid();
 draft jsonb:='{"name":"R68 auth QA","org_kind":"community","competition":"none","duration_hours":72,"start_mode":"now","tasks":[{"kind":"custom","title":"QA task","points":1,"repeat":"unlimited"}]}';
 bp jsonb:='{"schema":1,"source":"rules","name":"מבצע חנוכה","days":8,"tasks":[{"key":"t1","kind":"torah","title":"חצי שעה לימוד","points":20,"repeat":"daily","dailyLimit":2,"approval":"auto"}],"groups":[{"name":"שבט יהודה","color":"spark"}],"rules":"תקנון קצר"}';
BEGIN
 IF current_user<>'service_role' THEN RAISE EXCEPTION 'not running as service_role'; END IF;
 -- the grant stays closed: service_role cannot read auth tables directly
 BEGIN PERFORM 1 FROM auth.users LIMIT 1; RAISE EXCEPTION 'service_role reads auth.users' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM 1 FROM auth.sessions LIMIT 1; RAISE EXCEPTION 'service_role reads auth.sessions' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF has_table_privilege('service_role','auth.users','SELECT') OR has_table_privilege('authenticated','auth.users','SELECT') OR has_table_privilege('anon','auth.users','SELECT') THEN
  RAISE EXCEPTION 'an API role has SELECT on auth.users'; END IF;
 -- R35: create-campaign (idempotent receipt)
 j:=public.gm_create_campaign_idempotent(o,q,draft); c:=(j->>'campaign_id')::uuid;
 IF c IS NULL OR (j->>'replayed')::boolean THEN RAISE EXCEPTION 'R35 create: %',j; END IF;
 j:=public.gm_create_campaign_idempotent(o,q,draft);
 IF (j->>'campaign_id')::uuid<>c OR NOT (j->>'replayed')::boolean THEN RAISE EXCEPTION 'R35 replay: %',j; END IF;
 BEGIN PERFORM public.gm_create_campaign_idempotent(ghost,gen_random_uuid(),draft); RAISE EXCEPTION 'R35 ghost owner accepted' USING errcode='55000';
 EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM<>'Owner unavailable' THEN RAISE EXCEPTION 'R35 ghost: %',SQLERRM; END IF; END;
 SELECT organization_id INTO org FROM public.campaigns WHERE id=c;
 -- R57: template save, replay, template from campaign
 j:=public.gm_r57_template_save(o,tpl,0,'מבצע חנוכה שלי','לסניף',bp);
 IF NOT (j->>'changed')::boolean OR (j->>'version')::int<>1 THEN RAISE EXCEPTION 'R57 save: %',j; END IF;
 IF NOT (public.gm_r57_template_save(o,tpl,0,'מבצע חנוכה שלי','לסניף',bp)->>'replayed')::boolean THEN RAISE EXCEPTION 'R57 replay'; END IF;
 j:=public.gm_r57_template_from_campaign(o,c,gen_random_uuid(),'R68 template');
 IF NOT (j->>'changed')::boolean THEN RAISE EXCEPTION 'R57 from campaign: %',j; END IF;
 IF (SELECT count(*) FROM public.gm_r57_campaign_templates WHERE owner_id=o)<>2 THEN RAISE EXCEPTION 'R57 template rows'; END IF;
 BEGIN PERFORM public.gm_r57_template_save(ghost,gen_random_uuid(),0,'תבנית','',bp); RAISE EXCEPTION 'R57 ghost owner accepted' USING errcode='55000';
 EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM<>'Forbidden' THEN RAISE EXCEPTION 'R57 ghost: %',SQLERRM; END IF; END;
 -- R60: operator customer list (masked email, search by email prefix) and customer card (full email)
 j:=public.gm_r60_admin(op,'customers','{}');
 SELECT x INTO it FROM jsonb_array_elements(j->'items') x WHERE (x->>'organization_id')::uuid=org;
 IF it IS NULL OR it->>'email'<>'r***@example.invalid' OR (it->>'campaigns')::int<>1 THEN RAISE EXCEPTION 'R60 customers: %',j; END IF;
 j:=public.gm_r60_admin(op,'customers','{"q":"r68owner@"}');
 IF jsonb_array_length(j->'items')<>1 OR (j->'items'->0->>'organization_id')::uuid<>org THEN RAISE EXCEPTION 'R60 search by email: %',j; END IF;
 IF jsonb_array_length(public.gm_r60_admin(op,'customers','{"q":"r68nobody@"}')->'items')<>0 THEN RAISE EXCEPTION 'R60 search miss'; END IF;
 j:=public.gm_r60_admin(op,'customer',jsonb_build_object('organization_id',org));
 IF j->>'email'<>'r68owner@example.invalid' OR (j->>'owner_id')::uuid<>o THEN RAISE EXCEPTION 'R60 customer: %',j; END IF;
 BEGIN PERFORM public.gm_r60_admin(o,'customers','{}'); RAISE EXCEPTION 'R60 owner is not operator' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 -- helpers: service_role only
 IF NOT public.gm_r68_auth_user_exists(o) OR public.gm_r68_auth_user_exists(ghost) OR public.gm_r68_auth_user_email(o)<>'r68owner@example.invalid' THEN RAISE EXCEPTION 'R68 helpers'; END IF;
END $qa$;
RESET ROLE;
SET LOCAL ROLE authenticated;
DO $qa$ BEGIN
 BEGIN PERFORM public.gm_r68_auth_user_email('c6800000-0000-4000-8000-000000000001'); RAISE EXCEPTION 'authenticated called the email helper' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.gm_r68_auth_user_exists('c6800000-0000-4000-8000-000000000001'); RAISE EXCEPTION 'authenticated called the exists helper' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $qa$;
RESET ROLE;
SET LOCAL ROLE anon;
DO $qa$ BEGIN
 BEGIN PERFORM public.gm_r68_auth_user_email('c6800000-0000-4000-8000-000000000001'); RAISE EXCEPTION 'anon called the email helper' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $qa$;
RESET ROLE;
SELECT 'R68_DB_QA_PASS';
ROLLBACK;
