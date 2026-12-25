-- Behaviour test for R114 (a payment received outside the site). Run after the full chain. Prints PASS.
\set ON_ERROR_STOP 1
BEGIN;
\set o '00000000-0000-4000-8000-00000114a0a1'
\set o2 '00000000-0000-4000-8000-00000114a0a2'
CREATE FUNCTION pg_temp.ok(p_what text, p_ok boolean) RETURNS void LANGUAGE plpgsql AS $f$
BEGIN IF p_ok IS NOT TRUE THEN RAISE EXCEPTION 'R114: %',p_what; END IF; END $f$;
CREATE FUNCTION pg_temp.refused(p_what text, p_sql text, p_msg text) RETURNS void LANGUAGE plpgsql AS $f$
DECLARE m text; BEGIN
 BEGIN EXECUTE p_sql; EXCEPTION WHEN OTHERS THEN m:=SQLERRM; END;
 IF m IS DISTINCT FROM p_msg THEN RAISE EXCEPTION 'R114: % (got: %)',p_what,coalesce(m,'no refusal'); END IF; END $f$;
-- a draft with a goal, two groups and one task
CREATE FUNCTION pg_temp.camp(p_extra jsonb, p_o uuid DEFAULT '00000000-0000-4000-8000-00000114a0a1') RETURNS uuid LANGUAGE sql AS $f$
 SELECT public.gm_create_campaign_s39(p_o,jsonb_build_object('name','בדיקה 114','org_kind','community','competition','both','theme_key','branch','duration_hours',72,'start_mode','now',
  'goal',jsonb_build_object('label','מעשים טובים','target',10),'groups','[{"name":"אדומים"},{"name":"כחולים"}]'::jsonb,
  'tasks','[{"kind":"tehillim","title":"פרק תהילים","points":5,"repeat":"unlimited","approval":"MANUAL"},{"kind":"tehillim","title":"ספר תהילים שלם","points":150,"repeat":"unlimited","approval":"MANUAL"},{"kind":"good-deed","title":"תפילה לזכות חייל","points":10,"repeat":"unlimited","approval":"MANUAL"}]'::jsonb,'description','','name_privacy','full')||p_extra)
$f$;
CREATE FUNCTION pg_temp.send(p_c uuid, p_r uuid, p_m uuid, p_p uuid, p_h text) RETURNS uuid LANGUAGE sql AS $f$
 SELECT public.gm_submit(p_c,p_r,p_m,p_p,p_h,gen_random_uuid(),1,'{"quantity":1}') $f$;
-- the run ended p_ago ago (the fixture moves the clock, so the guards of the run table are off for a moment)
CREATE FUNCTION pg_temp.ended(p_r uuid, p_ago interval) RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
 SET CONSTRAINTS ALL IMMEDIATE;
 ALTER TABLE public.campaign_runs DISABLE TRIGGER USER;
 UPDATE public.campaign_runs SET starts_at=now()-p_ago-interval '3 days',ends_at=now()-p_ago,scheduled_end_at=now()-p_ago WHERE id=p_r;
 ALTER TABLE public.campaign_runs ENABLE TRIGGER USER;
 UPDATE public.submissions SET created_at=now()-p_ago-interval '1 day' WHERE run_id=p_r;
END $f$;
ALTER TABLE public.campaign_runs DROP CONSTRAINT gm_free_entitlement_bounds;
\o /dev/null
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES(:'o','owner114@test.example',now()),(:'o2','second114@test.example',now());
INSERT INTO public.gm_platform_operators(user_id,active) VALUES(:'o',true),(:'o2',true);
DELETE FROM public.gm_platform_operators WHERE user_id=:'o2';
\set rq '00000000-0000-4000-8000-0000011400f1'
SELECT pg_temp.camp('{}',:'o2') AS c \gset
SELECT pg_temp.refused('only an operator',format('SELECT public.gm_r114_record_payment(%L,%L,gen_random_uuid(),''regular'',24900,''bit'',''קבלה 7'')',:'o2',:'c'),'Forbidden');
SELECT pg_temp.refused('no receipt',format('SELECT public.gm_r114_record_payment(%L,%L,gen_random_uuid(),''regular'',24900,''bit'','' '')',:'o',:'c'),'Invalid payment');
SELECT pg_temp.refused('no such method',format('SELECT public.gm_r114_record_payment(%L,%L,gen_random_uuid(),''regular'',24900,''crypto'',''קבלה 7'')',:'o',:'c'),'Invalid payment');
SELECT public.gm_r114_record_payment(:'o',:'c',:'rq','regular',20000,'bit','קבלה 7')->>'order_id' AS ord \gset
SELECT pg_temp.ok('the same click is the same payment',(public.gm_r114_record_payment(:'o',:'c',:'rq','regular',20000,'bit','קבלה 7')->>'replayed')::boolean AND (SELECT count(*)=1 FROM public.payment_orders WHERE campaign_id=:'c'));
SELECT pg_temp.refused('the same click with another amount',format('SELECT public.gm_r114_record_payment(%L,%L,%L,''regular'',24900,''bit'',''קבלה 7'')',:'o',:'c',:'rq'),'Payment request conflict');
SELECT pg_temp.refused('not twice',format('SELECT public.gm_r114_record_payment(%L,%L,gen_random_uuid(),''regular'',24900,''bit'',''קבלה 8'')',:'o',:'c'),'Pending checkout exists');
SELECT pg_temp.refused('no gift on top of a payment',format('SELECT public.gm_s46_grant(%L,%L,gen_random_uuid(),''regular'',14,''מתנה בטעות'')',:'o',:'c'),'Grant unavailable');
SELECT pg_temp.ok('the campaign did not start',(SELECT status='DRAFT' FROM public.campaigns WHERE id=:'c') AND NOT EXISTS(SELECT 1 FROM public.campaign_runs WHERE campaign_id=:'c'));
SELECT pg_temp.ok('the owner sees a paid order that waits',(SELECT p->>'state'='VERIFIED' AND (p->>'redeemed')='false' AND (p->>'amount_agorot')='20000' FROM jsonb_array_elements(public.gm_r60_owner_commerce(:'o2','purchases','{}')->'items') p));
SELECT pg_temp.ok('written in the log with the receipt',(SELECT metadata->>'receipt'='קבלה 7' AND metadata->>'method'='bit' FROM public.gm_operator_audit WHERE action='payment.recorded' AND metadata->>'order_id'=:'ord'));
SELECT pg_temp.ok('a stranger does not activate it',NOT EXISTS(SELECT 1 FROM public.gm_paid_redemptions WHERE order_id=:'ord'));
SELECT pg_temp.ok('the owner activates, 10 days',(public.gm_r107_activate_paid(:'o2',:'c',:'ord',10)->>'activated')::boolean);
SELECT pg_temp.ok('80 places, paid, 10 days from now',(SELECT participant_limit=80 AND entitlement_kind='PAID' AND ends_at BETWEEN now()+interval '9 days 23 hours' AND now()+interval '10 days 1 hour' FROM public.campaign_runs WHERE campaign_id=:'c'));
SELECT pg_temp.refused('a running paid campaign goes through the usual purchase',format('SELECT public.gm_r114_record_payment(%L,%L,gen_random_uuid(),''extended'',34900,''bit'',''קבלה 9'')',:'o',:'c'),'Campaign cannot purchase plan');
SELECT pg_temp.ok('closed to browsers',NOT has_function_privilege('authenticated','public.gm_r114_record_payment(uuid,uuid,uuid,text,integer,text,text)','EXECUTE') AND NOT has_function_privilege('anon','public.gm_r114_record_payment(uuid,uuid,uuid,text,integer,text,text)','EXECUTE'));
\o
SELECT 'R114 PASS';
ROLLBACK;
