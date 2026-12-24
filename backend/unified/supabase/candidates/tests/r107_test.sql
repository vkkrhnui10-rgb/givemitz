-- Behaviour test for R107 (a paid period is given whole, and money never gets stuck). Run after the full chain. Prints PASS.
-- Every numbered part is a finding of the business review; each one fails without R107.
\set ON_ERROR_STOP 1
BEGIN;
\set o '00000000-0000-4000-8000-00000107a0a1'
\set op '00000000-0000-4000-8000-00000107a0a2'
CREATE FUNCTION pg_temp.ok(p_what text, p_ok boolean) RETURNS void LANGUAGE plpgsql AS $f$
BEGIN IF p_ok IS NOT TRUE THEN RAISE EXCEPTION 'R107: %',p_what; END IF; END $f$;
CREATE FUNCTION pg_temp.refused(p_what text, p_sql text, p_msg text) RETURNS void LANGUAGE plpgsql AS $f$
DECLARE m text; BEGIN
 BEGIN EXECUTE p_sql; EXCEPTION WHEN OTHERS THEN m:=SQLERRM; END;
 IF m IS DISTINCT FROM p_msg THEN RAISE EXCEPTION 'R107: % (got: %)',p_what,coalesce(m,'no refusal'); END IF; END $f$;
CREATE FUNCTION pg_temp.camp(p_extra jsonb) RETURNS uuid LANGUAGE sql AS $f$
 SELECT public.gm_create_campaign_s39('00000000-0000-4000-8000-00000107a0a1',jsonb_build_object('name','בדיקה 107','org_kind','community','competition','none','theme_key','branch','duration_hours',72,'start_mode','now','goal',NULL,'groups','[]'::jsonb,
  'tasks','[{"kind":"good-deed","title":"מעשה טוב","points":10,"repeat":"unlimited","approval":"AUTO","special":false}]'::jsonb,'description','','name_privacy','full')||p_extra)
$f$;
-- what the payment page and the provider do: an order, then a verified payment
CREATE FUNCTION pg_temp.pay(p_c uuid, p_plan text, p_up boolean, p_ref text) RETURNS uuid LANGUAGE plpgsql AS $f$
DECLARE o uuid; BEGIN
 o:=(public.gm_prepare_grow_order('00000000-0000-4000-8000-00000107a0a1',p_c,gen_random_uuid(),p_plan,p_up)->>'order_id')::uuid;
 UPDATE public.payment_orders SET state='VERIFIED',verified_at=clock_timestamp(),provider_reference='grow:r107-'||p_ref WHERE id=o;
 RETURN o; END $f$;
CREATE FUNCTION pg_temp.back(p_c uuid, p_by interval) RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
 SET CONSTRAINTS ALL IMMEDIATE;
 ALTER TABLE public.campaign_runs DISABLE TRIGGER USER;
 UPDATE public.campaign_runs SET starts_at=starts_at-p_by,ends_at=ends_at-p_by,scheduled_end_at=scheduled_end_at-p_by,entitlement_deadline_at=entitlement_deadline_at-p_by,entitlement_activated_at=entitlement_activated_at-p_by WHERE campaign_id=p_c;
 ALTER TABLE public.campaign_runs ENABLE TRIGGER USER;
END $f$;
-- a draft with an approved final raffle
CREATE FUNCTION pg_temp.raffle(p_c uuid) RETURNS void LANGUAGE plpgsql AS $f$
DECLARE t text:=E'תקנון הגרלה ארוך מספיק כדי לעבור את המינימום של ארבעים תווים.\nFINAL: פרס ראשון | פרס שני\nFINAL_ENTRIES: TASK_REWARDS_AND_DAILY_BONUS'; BEGIN
 INSERT INTO public.gm_campaign_story(campaign_id,rules_text,updated_by) VALUES(p_c,t,'00000000-0000-4000-8000-00000107a0a1');
 PERFORM public.gm_r36_approve_final('00000000-0000-4000-8000-00000107a0a2',p_c,'["פרס ראשון","פרס שני"]',t);
END $f$;
CREATE FUNCTION pg_temp.days(p_c uuid) RETURNS numeric LANGUAGE sql AS $f$ SELECT round((extract(epoch FROM ends_at-clock_timestamp())/86400)::numeric,2) FROM public.campaign_runs WHERE campaign_id=p_c $f$;
\o /dev/null
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES(:'o','owner107@test.example',now()),(:'op','operator107@test.example',now());
INSERT INTO public.gm_platform_operators(user_id,active) VALUES(:'op',true);
SELECT pg_temp.camp('{}') AS c \gset
SAVEPOINT base;

-- 1: the whole period by default, the owner's shorter choice when there is one, and "continue" until the last day of the package
SELECT pg_temp.pay(:'c','regular',false,'1') AS po \gset
SELECT public.gm_settle_verified_order(:'o',:'c',:'po') AS st \gset
SELECT pg_temp.ok('1: a new payment waits for the owner',:'st'::jsonb->>'activated'='false' AND NOT EXISTS(SELECT 1 FROM public.campaign_runs WHERE campaign_id=:'c'));
SAVEPOINT paid;
SELECT public.gm_r107_activate_paid(:'o',:'c',:'po',NULL) AS a \gset
SELECT pg_temp.ok('1: the whole period',pg_temp.days(:'c')=30 AND :'a'::jsonb->>'activated'='true');
SELECT public.gm_r107_activate_paid(:'o',:'c',:'po',5);
SELECT pg_temp.ok('1: a second press changes nothing',pg_temp.days(:'c')=30 AND (SELECT count(*) FROM public.gm_paid_redemptions WHERE campaign_id=:'c')=1);
ROLLBACK TO paid;
SELECT public.gm_apply_verified_order(:'o',:'c',:'po');
SELECT pg_temp.ok('1: the old route gives the whole period too',pg_temp.days(:'c')=30);
ROLLBACK TO paid;
SELECT pg_temp.refused('1: days out of range',format('SELECT public.gm_r107_activate_paid(%L,%L,%L,31)',:'o',:'c',:'po'),'Invalid paid activation');
SELECT pg_temp.refused('1: a stranger',format('SELECT public.gm_r107_activate_paid(%L,%L,%L,7)',:'op',:'c',:'po'),'Paid activation unavailable');
SELECT public.gm_r107_activate_paid(:'o',:'c',:'po',7);
SELECT pg_temp.ok('1: the shorter choice',pg_temp.days(:'c')=7);
SELECT public.gm_admin_campaign_record(:'o',:'c')->'entitlement' AS e \gset
SELECT pg_temp.ok('1: the record knows the last day of the package',(:'e'::jsonb->>'entitlement_deadline_at')::timestamptz>now()+interval '29 days' AND :'e'::jsonb->>'dates_fixed'='false');
SELECT pg_temp.back(:'c','8 days');
SELECT pg_temp.ok('1: the campaign ended',pg_temp.days(:'c')=-1);
SELECT public.gm_extend_paid(:'o',:'c',(SELECT entitlement_deadline_at FROM public.campaign_runs WHERE campaign_id=:'c'));
SELECT pg_temp.ok('1: and continues without paying again',pg_temp.days(:'c')=22);
SELECT pg_temp.ok('1: the public page is asked for again',(SELECT published_at IS NULL FROM public.gm_public_snapshot_jobs WHERE campaign_id=:'c'));
-- 8: a second period bought after the end waits; bought while the campaign runs it is added at once
SAVEPOINT live;
SELECT pg_temp.pay(:'c','regular',false,'2') AS po2 \gset
SELECT public.gm_settle_verified_order(:'o',:'c',:'po2');
SELECT pg_temp.ok('8: added while it runs',pg_temp.days(:'c')=52);
ROLLBACK TO live;
UPDATE public.campaign_runs SET ends_at=now()-interval '1 hour',scheduled_end_at=now()-interval '1 hour' WHERE campaign_id=:'c';
SELECT pg_temp.pay(:'c','regular',false,'2') AS po2 \gset
SELECT public.gm_settle_verified_order(:'o',:'c',:'po2') AS st \gset
SELECT pg_temp.ok('8: after the end it waits for the owner',:'st'::jsonb->>'activated'='false' AND pg_temp.days(:'c')<0);
ROLLBACK TO base;
-- a complimentary grant of N days runs N days
SELECT public.gm_s46_grant(:'op',:'c',gen_random_uuid(),'regular',14,'בדיקה של מענק');
SELECT pg_temp.ok('1: a grant runs all its days',pg_temp.days(:'c')=14);
ROLLBACK TO base;

-- 4: an approved raffle fixes the dates. A package bought while the free run is open adds the places and keeps the dates
SELECT pg_temp.raffle(:'c');
SELECT public.gm_activate_free(:'o',:'c');
SELECT ends_at AS fixed FROM public.campaign_runs WHERE campaign_id=:'c' \gset
SELECT pg_temp.ok('4: the record says the dates are fixed',public.gm_admin_campaign_record(:'o',:'c')->'entitlement'->>'dates_fixed'='true');
SAVEPOINT raf;
SELECT pg_temp.pay(:'c','regular',false,'4') AS po \gset
SELECT public.gm_settle_verified_order(:'o',:'c',:'po') AS st \gset
SELECT pg_temp.ok('4: the places are added at once, the dates stay',:'st'::jsonb->>'activated'='true' AND (SELECT participant_limit=80 AND ends_at=:'fixed' AND mode='LIVE' FROM public.campaign_runs WHERE campaign_id=:'c') AND (SELECT plan_code='regular' FROM public.campaigns WHERE id=:'c'));
SELECT pg_temp.refused('4: a second period is refused before the payment',format('SELECT public.gm_prepare_grow_order(%L,%L,gen_random_uuid(),''regular'',false)',:'o',:'c'),'Approved raffle fixes run window');
SELECT pg_temp.pay(:'c','extended',true,'5') AS up \gset
SELECT public.gm_settle_verified_order(:'o',:'c',:'up');
SELECT pg_temp.ok('4: an upgrade raises the places',(SELECT participant_limit=350 AND ends_at=:'fixed' FROM public.campaign_runs WHERE campaign_id=:'c'));
-- 19: such a campaign ends on its day
SELECT pg_temp.refused('19: the raffle keeps its day',format('SELECT public.gm_r107_end_now(%L,%L)',:'o',:'c'),'Approved final plan fixes run window');
ROLLBACK TO raf;
SELECT (public.gm_prepare_grow_order(:'o',:'c',gen_random_uuid(),'regular',false)->>'order_id') AS late \gset
SELECT pg_temp.back(:'c','4 days');
SELECT pg_temp.refused('4: refused before the payment when the run is over',format('SELECT public.gm_prepare_grow_order(%L,%L,gen_random_uuid(),''regular'',false)',:'o',:'c'),'Approved raffle fixes run window');
-- 6: the payment page was already open: the money goes to the operator, once
UPDATE public.payment_orders SET state='VERIFIED',verified_at=now(),provider_reference='grow:r107-6' WHERE id=:'late';
SELECT public.gm_settle_verified_order(:'o',:'c',:'late') AS st \gset
SELECT public.gm_settle_verified_order(:'o',:'c',:'late');
SELECT pg_temp.ok('6: a raffle that is over gives the money back',:'st'::jsonb@>'{"activated":false,"refund_due":true}' AND (SELECT count(*) FROM public.gm_r60_payment_exceptions WHERE order_id=:'late' AND reason='PLAN_NOT_APPLIED')=1);
ROLLBACK TO base;

-- 6: an upgrade that was paid after the package ended
SELECT pg_temp.pay(:'c','regular',false,'7') AS po \gset
SELECT public.gm_r107_activate_paid(:'o',:'c',:'po',NULL);
SELECT (public.gm_prepare_grow_order(:'o',:'c',gen_random_uuid(),'extended',true)->>'order_id') AS up \gset
SELECT pg_temp.back(:'c','31 days');
UPDATE public.payment_orders SET state='VERIFIED',verified_at=now(),provider_reference='grow:r107-8' WHERE id=:'up';
SELECT public.gm_settle_verified_order(:'o',:'c',:'up');
SELECT pg_temp.ok('6: the owner sees a refund, not a waiting package',public.gm_grow_order_status(:'o',:'up')->>'refund_due'='true' AND coalesce(public.gm_admin_campaign_record(:'o',:'c')->'paid_credit','null')='null');
SELECT pg_temp.ok('6: the next purchase is open',public.gm_prepare_grow_order(:'o',:'c',gen_random_uuid(),'regular',false)->>'state'='PENDING');
SELECT public.gm_r107_activate_paid(:'o',:'c',:'up',NULL) AS a \gset
SELECT pg_temp.ok('6: activating it answers "refund"',:'a'::jsonb@>'{"activated":false,"refund_due":true}');
SELECT id AS x FROM public.gm_r60_payment_exceptions WHERE order_id=:'up' \gset
SELECT pg_temp.ok('6: exactly one line for the operator',(SELECT count(*) FROM public.gm_r60_payment_exceptions WHERE order_id=:'up')=1);
ROLLBACK TO base;
SELECT pg_temp.pay(:'c','regular',false,'9') AS po \gset
UPDATE public.campaigns SET status='CANCELLED' WHERE id=:'c';
SELECT pg_temp.ok('6: a cancelled campaign',public.gm_r107_unusable(:'po'));
SELECT public.gm_r107_to_refund(:'po'); SELECT public.gm_r107_to_refund(:'po');
SELECT pg_temp.ok('6: once',(SELECT count(*) FROM public.gm_r60_payment_exceptions WHERE order_id=:'po')=1);
ROLLBACK TO base;

-- 17: an extended package that is over does not block a regular one, and its places do not carry over
SELECT pg_temp.pay(:'c','extended',false,'10') AS po \gset
SELECT public.gm_r107_activate_paid(:'o',:'c',:'po',NULL);
SELECT pg_temp.refused('17: not while it lasts',format('SELECT public.gm_prepare_grow_order(%L,%L,gen_random_uuid(),''regular'',false)',:'o',:'c'),'Campaign cannot purchase plan');
SELECT pg_temp.back(:'c','31 days');
SELECT pg_temp.pay(:'c','regular',false,'11') AS po2 \gset
SELECT public.gm_r107_activate_paid(:'o',:'c',:'po2',10);
SELECT pg_temp.ok('17: a regular period after an extended one',pg_temp.days(:'c')=10 AND (SELECT participant_limit FROM public.campaign_runs WHERE campaign_id=:'c')=80);
ROLLBACK TO base;

-- 9: a free campaign that was planned for a date
UPDATE public.campaigns SET start_mode='date',requested_start_date=(clock_timestamp() AT TIME ZONE timezone)::date+1 WHERE id=:'c';
SELECT pg_temp.refused('9: not before its date',format('SELECT public.gm_activate_free(%L,%L)',:'o',:'c'),'Free campaign must start now and last 1–3 days');
UPDATE public.campaigns SET requested_start_date=(clock_timestamp() AT TIME ZONE timezone)::date WHERE id=:'c';
SELECT public.gm_activate_free(:'o',:'c');
SELECT pg_temp.ok('9: from its date on',pg_temp.days(:'c')=3);
-- 19: end now
SELECT id AS r FROM public.campaign_runs WHERE campaign_id=:'c' \gset
SELECT id AS m FROM public.missions WHERE campaign_id=:'c' \gset
SELECT public.gm_enroll_with_recovery(:'c',:'r','דן',NULL,repeat('a',64),repeat('b',64)) AS p \gset
UPDATE public.gm_public_snapshot_jobs SET published_at=now(),next_due_at=now()+interval '1 minute' WHERE campaign_id=:'c';
SELECT pg_temp.refused('19: only the owner',format('SELECT public.gm_r107_end_now(%L,%L)',:'op',:'c'),'Forbidden');
SELECT public.gm_r107_end_now(:'o',:'c') AS n \gset
SELECT pg_temp.ok('19: it ended',:'n'::jsonb->>'already_ended'='false' AND (SELECT ends_at<=clock_timestamp() FROM public.campaign_runs WHERE id=:'r'));
SELECT pg_temp.ok('19: the last page is published',(SELECT published_at IS NULL AND next_due_at='-infinity' FROM public.gm_public_snapshot_jobs WHERE campaign_id=:'c'));
SELECT pg_temp.refused('19: no reports after it',format('SELECT public.gm_submit(%L,%L,%L,%L,repeat(''a'',64),gen_random_uuid(),1,''{"quantity":1}'')',:'c',:'r',:'m',:'p'),'Campaign run not active');
SELECT public.gm_r107_end_now(:'o',:'c') AS n2 \gset
SELECT pg_temp.ok('19: a second press changes nothing',:'n2'::jsonb->>'already_ended'='true' AND :'n2'::jsonb->>'ends_at'=:'n'::jsonb->>'ends_at' AND (SELECT count(*) FROM public.audit_events WHERE campaign_id=:'c' AND action='campaign.ended')=1);
SELECT public.gm_extend_free(:'o',:'c',now()+interval '1 day');
SELECT pg_temp.ok('19: inside the free 72 hours it can go on',pg_temp.days(:'c')>0.9);
ROLLBACK TO base;
SELECT pg_temp.refused('19: a draft has nothing to end',format('SELECT public.gm_r107_end_now(%L,%L)',:'o',:'c'),'Campaign not active');
\o
DO $t$
DECLARE f text; BEGIN
 FOREACH f IN ARRAY ARRAY['gm_r107_dates_fixed(uuid)','gm_r107_full_blocked(uuid)','gm_r107_unusable(uuid)','gm_r107_refund_due(uuid)','gm_r107_to_refund(uuid)','gm_r107_activate_paid(uuid,uuid,uuid,integer)','gm_r107_end_now(uuid,uuid)',
  'gm_apply_verified_order(uuid,uuid,uuid)','gm_prepare_grow_order(uuid,uuid,uuid,text,boolean)','gm_settle_verified_order(uuid,uuid,uuid)','gm_extend_paid(uuid,uuid,timestamptz)'] LOOP
  IF has_function_privilege('anon','public.'||f,'EXECUTE') OR has_function_privilege('authenticated','public.'||f,'EXECUTE') OR NOT has_function_privilege('service_role','public.'||f,'EXECUTE') THEN RAISE EXCEPTION 'R107: ACL of %',f; END IF;
 END LOOP;
 RAISE NOTICE 'R107 PASS';
END $t$;
ROLLBACK;
