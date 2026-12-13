-- DISPOSABLE PG ONLY, after all base migrations and candidates through R51. Rolled back.
BEGIN;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('c5100000-0000-4000-8000-000000000001','r51owner@example.invalid',now());
CREATE TEMP TABLE r51(k text PRIMARY KEY, cid uuid, oid uuid);
GRANT ALL ON r51 TO service_role;
SET LOCAL ROLE service_role;
DO $$ DECLARE o uuid:='c5100000-0000-4000-8000-000000000001'; c uuid; q jsonb; k text;
BEGIN
 FOREACH k IN ARRAY ARRAY['in_window'] LOOP
  c:=public.gm_create_campaign_s39(o,jsonb_build_object('name','R51 '||k,'org_kind','youth','competition','none','duration_hours',72,'start_mode','now','tasks',jsonb_build_array(jsonb_build_object('kind','custom','title','QA task','points',1,'repeat','unlimited'))));
  q:=public.gm_prepare_grow_order(o,c,gen_random_uuid(),'regular',false);
  PERFORM public.gm_bind_grow_link(o,c,(q->>'order_id')::uuid,'qa51-'||replace(k,'_','-'),'https://checkout.example.invalid/qa51-'||k);
  PERFORM public.gm_accept_grow_payment((q->>'order_id')::uuid,'qa51-'||replace(k,'_','-'),'qa51-tx-'||replace(k,'_','-'),(q->>'amount_agorot')::int,'ILS');
  IF public.gm_settle_verified_order(o,c,(q->>'order_id')::uuid)->>'activated'<>'false' THEN RAISE EXCEPTION 'settle %',k; END IF;
  INSERT INTO r51 VALUES(k,c,(q->>'order_id')::uuid);
 END LOOP;
END $$;
RESET ROLE;
-- Backdate payments (test only): 10, 40 and 70 days ago.
UPDATE public.payment_orders p SET verified_at=clock_timestamp()-(CASE r.k WHEN 'in_window' THEN 10 WHEN 'late' THEN 40 ELSE 70 END)*interval '1 day' FROM r51 r WHERE p.id=r.oid;
SET LOCAL ROLE service_role;
DO $$ DECLARE o uuid:='c5100000-0000-4000-8000-000000000001'; r record; s jsonb;
BEGIN
 -- Within the window: 30 days from activation, as before.
 SELECT * INTO r FROM r51 WHERE k='in_window';
 s:=public.gm_apply_verified_order(o,r.cid,r.oid);
 IF (s->>'deadline_at')::timestamptz<clock_timestamp()+interval '29 days 23 hours' THEN RAISE EXCEPTION 'in window: %', s; END IF;
 -- R69 (13.12.2026) superseded the late rules of R51 (counting from the end of the window, refusal after 60 days):
 -- late and very late activation are covered by r69_paid_never_expires_pg17.sql.
 IF has_function_privilege('anon','public.gm_apply_verified_order(uuid,uuid,uuid)','EXECUTE') OR has_function_privilege('authenticated','public.gm_apply_verified_order(uuid,uuid,uuid)','EXECUTE') THEN RAISE EXCEPTION 'exposed'; END IF;
 RAISE NOTICE 'R51 PASS';
END $$;
RESET ROLE;
ROLLBACK;
