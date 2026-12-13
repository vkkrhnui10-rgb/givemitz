-- DISPOSABLE PG ONLY, after all base migrations and candidates through R69. Rolled back.
BEGIN;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('c6900000-0000-4000-8000-000000000001','r69owner@example.invalid',now());
CREATE TEMP TABLE r69(k text PRIMARY KEY, cid uuid, oid uuid);
GRANT ALL ON r69 TO service_role;
SET LOCAL ROLE service_role;
DO $$ DECLARE o uuid:='c6900000-0000-4000-8000-000000000001'; c uuid; q jsonb; k text;
BEGIN
 FOREACH k IN ARRAY ARRAY['in_window','late','very_late'] LOOP
  c:=public.gm_create_campaign_s39(o,jsonb_build_object('name','R69 '||k,'org_kind','youth','competition','none','duration_hours',72,'start_mode','now','tasks',jsonb_build_array(jsonb_build_object('kind','custom','title','QA task','points',1,'repeat','unlimited'))));
  q:=public.gm_prepare_grow_order(o,c,gen_random_uuid(),'regular',false);
  PERFORM public.gm_bind_grow_link(o,c,(q->>'order_id')::uuid,'qa69-'||replace(k,'_','-'),'https://checkout.example.invalid/qa69-'||k);
  PERFORM public.gm_accept_grow_payment((q->>'order_id')::uuid,'qa69-'||replace(k,'_','-'),'qa69-tx-'||replace(k,'_','-'),(q->>'amount_agorot')::int,'ILS');
  IF public.gm_settle_verified_order(o,c,(q->>'order_id')::uuid)->>'activated'<>'false' THEN RAISE EXCEPTION 'settle %',k; END IF;
  INSERT INTO r69 VALUES(k,c,(q->>'order_id')::uuid);
 END LOOP;
END $$;
RESET ROLE;
-- Backdate payments (test only): 10, 40 and 400 days ago.
UPDATE public.payment_orders p SET verified_at=clock_timestamp()-(CASE r.k WHEN 'in_window' THEN 10 WHEN 'late' THEN 40 ELSE 400 END)*interval '1 day' FROM r69 r WHERE p.id=r.oid;
SET LOCAL ROLE service_role;
DO $$ DECLARE o uuid:='c6900000-0000-4000-8000-000000000001'; r record; s jsonb; kk text;
BEGIN
 -- Within the window: 30 days from activation, as before.
 SELECT * INTO r FROM r69 WHERE k='in_window';
 s:=public.gm_apply_verified_order(o,r.cid,r.oid);
 IF (s->>'deadline_at')::timestamptz<clock_timestamp()+interval '29 days 23 hours' THEN RAISE EXCEPTION 'in window: %', s; END IF;
 -- Late (40 days after payment) and very late (400 days): both activate, and the 30 days count from the activation.
 FOREACH kk IN ARRAY ARRAY['late','very_late'] LOOP
  SELECT * INTO r FROM r69 WHERE r69.k=kk;
  s:=public.gm_apply_verified_order(o,r.cid,r.oid);
  IF (s->>'deadline_at')::timestamptz<clock_timestamp()+interval '29 days 23 hours' OR (s->>'deadline_at')::timestamptz>clock_timestamp()+interval '30 days 1 hour' OR (SELECT status FROM public.campaigns WHERE id=r.cid)<>'LIVE' THEN RAISE EXCEPTION '%: %',kk,s; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.gm_paid_redemptions WHERE order_id=r.oid) THEN RAISE EXCEPTION '% not recorded',kk; END IF;
  -- replay is idempotent
  IF (public.gm_apply_verified_order(o,r.cid,r.oid)->>'replayed')<>'true' THEN RAISE EXCEPTION '% replay',kk; END IF;
 END LOOP;
 IF has_function_privilege('anon','public.gm_apply_verified_order(uuid,uuid,uuid)','EXECUTE') OR has_function_privilege('authenticated','public.gm_apply_verified_order(uuid,uuid,uuid)','EXECUTE') THEN RAISE EXCEPTION 'exposed'; END IF;
 RAISE NOTICE 'R69 PASS';
END $$;
RESET ROLE;
ROLLBACK;
