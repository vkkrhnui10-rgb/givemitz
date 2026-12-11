-- R62 candidate: abuse limits (token buckets) for the public / participant Edge write routes. NOT APPLIED.
-- 2026-12-11, Claude (worker "infra", phase 2, track G). Needs nothing beyond the S46 actor model; independent of R56-R61.
-- Redefines NO existing function. Creates only gm_r62_* tables and functions (drift guard = absence/presence checks).
--
-- Why a Postgres bucket and not a paid service: Supabase Free, no Redis/KV. The Edge already holds a per-isolate in-memory
-- guard (cheap, stops a flood without a DB call) but isolates are many and short-lived, so a write that matters is also
-- checked here, in ONE statement per request (INSERT .. ON CONFLICT DO UPDATE on an UNLOGGED table: no WAL, a crash simply
-- empties the buckets, which is the safe direction for a rate limit).
--
-- Privacy (Israel, minors): the database never receives an IP address or a credential. The Edge sends
--   key = first 32 hex of HMAC-SHA256(server secret, 'givemitz:rl:v1:<kind>:<UTC day>:<value>')
-- so a key cannot be reversed, cannot be joined to another day's key, and is worthless without the Edge secret.
-- Rows hold no campaign, no profile and no user id. A row whose bucket is full again carries no information and is deleted
-- (opportunistically, at most every 5 minutes, bounded), so nothing here outlives ~1 hour of inactivity.
--
-- Rules live in gm_r62_rate_rules (owner/operator can tune or disable a row with plain SQL; see the runbook in
-- backend/unified/evidence/unified/p2_infra_abuse_limits.md). capacity = burst, refill_per_min = sustained rate.
-- Per-IP limits are generous on purpose: a whole school class shares one NAT address. Per-credential limits are tighter.
-- The existing per-profile DB limits (reports 50/15 min, proofs, coupons, service requests) stay as they are.
--
-- Performance (phase-2 package 4, evidence p2_infra_performance.md): gm_r58_analytics (R58) gets plan_cache_mode =
-- force_custom_plan. With the generic plan a pooled connection switches to after 5 calls, its impact-units query starts
-- from a seq scan of ALL participant_profiles of the platform (the "(g IS NULL OR p.group_id=g)" filter is estimated at
-- 80 rows) and probes impact_ledger once per profile: 14,150 shared buffers at 50 campaigns, 26,375 at 100 (grows with
-- the platform). With custom plans: 1,837 at 100 campaigns. ALTER only (no body change); skipped when R58 is absent.
BEGIN;
DO $guard$ BEGIN
 IF to_regclass('public.gm_r62_rate_rules') IS NOT NULL OR to_regclass('public.gm_r62_rate_buckets') IS NOT NULL
  OR to_regprocedure('public.gm_r62_rate_take(text,text,text)') IS NOT NULL THEN
  RAISE EXCEPTION 'R62_VERSION_DRIFT: already applied' USING errcode='55000'; END IF;
 IF to_regprocedure('public.gm_s46_actor_allowed(uuid)') IS NULL THEN
  RAISE EXCEPTION 'R62_VERSION_DRIFT: S46 missing' USING errcode='55000'; END IF;
END $guard$;

CREATE TABLE public.gm_r62_rate_rules(
 route text NOT NULL CHECK (route ~ '^[a-z][a-z0-9_]{1,30}$'),
 kind text NOT NULL CHECK (kind IN ('ip','cred')),
 capacity integer NOT NULL CHECK (capacity BETWEEN 1 AND 100000),
 refill_per_min double precision NOT NULL CHECK (refill_per_min > 0 AND refill_per_min <= 100000),
 enabled boolean NOT NULL DEFAULT true,
 note text NOT NULL DEFAULT '' CHECK (length(note) <= 200),
 PRIMARY KEY (route,kind),
 -- A bucket must refill completely within one hour, so an idle row (> 1 h) is always safe to delete.
 CONSTRAINT gm_r62_refills_within_hour CHECK (capacity/refill_per_min <= 60)
);
INSERT INTO public.gm_r62_rate_rules(route,kind,capacity,refill_per_min,note) VALUES
 ('join','ip',120,60,'enrollment per network (a class joins together; Turnstile is the main guard)'),
 ('recover','ip',30,10,'profile recovery per network'),
 ('recover','cred',10,1,'recovery attempts per target profile'),
 ('report','ip',1200,600,'report requests per network'),
 ('report','cred',60,30,'report requests per device credential (DB keeps 50/15 min per profile)'),
 ('quiz','ip',600,300,'quiz answers per network'),
 ('quiz','cred',20,10,'quiz answers per device credential'),
 ('box','ip',600,300,'surprise box opens per network'),
 ('box','cred',20,10,'surprise box opens per device credential'),
 ('pwrite','ip',600,300,'other participant writes (goal, shop buy, daily surprise) per network'),
 ('pwrite','cred',30,15,'other participant writes per device credential'),
 ('proof','ip',120,60,'photo proof uploads per network'),
 ('proof','cred',10,5,'photo proof uploads per device credential (DB keeps 20/day per profile)'),
 ('coupon','ip',60,20,'coupon attempts per network (DB keeps its own per-owner guard)'),
 ('coupon','cred',15,5,'coupon attempts per signed-in account'),
 ('support','ip',30,10,'service requests per network'),
 ('support','cred',10,2,'service requests per signed-in account (DB keeps 5 open / 10 a day)'),
 ('transfer','ip',30,10,'ownership transfer accept per network'),
 ('transfer','cred',10,2,'ownership transfer accept per signed-in account');

-- UNLOGGED: rate state is disposable. key_hash is an HMAC prefix computed in the Edge (never an IP or a token).
CREATE UNLOGGED TABLE public.gm_r62_rate_buckets(
 route text NOT NULL,
 kind text NOT NULL CHECK (kind IN ('ip','cred')),
 key_hash text NOT NULL CHECK (key_hash ~ '^[0-9a-f]{32}$'),
 tokens double precision NOT NULL,
 last_allowed boolean NOT NULL,
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY (route,kind,key_hash)
) WITH (fillfactor=70);  -- HOT updates: the row is rewritten on every request
CREATE TABLE public.gm_r62_rate_meta(id smallint PRIMARY KEY CHECK (id=1), last_cleanup timestamptz NOT NULL);
INSERT INTO public.gm_r62_rate_meta VALUES (1,'-infinity');

ALTER TABLE public.gm_r62_rate_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gm_r62_rate_buckets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gm_r62_rate_meta ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.gm_r62_rate_rules,public.gm_r62_rate_buckets,public.gm_r62_rate_meta FROM PUBLIC,anon,authenticated,service_role;

-- Deletes rows idle for more than an hour (their bucket is full again: deleting them changes no decision). Bounded.
CREATE FUNCTION public.gm_r62_rate_cleanup(p_limit integer DEFAULT 5000) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE n integer;
BEGIN
 IF p_limit IS NULL OR p_limit<1 OR p_limit>50000 THEN RAISE EXCEPTION 'Invalid limit' USING errcode='22023'; END IF;
 DELETE FROM public.gm_r62_rate_buckets b WHERE (b.route,b.kind,b.key_hash) IN (
   SELECT x.route,x.kind,x.key_hash FROM public.gm_r62_rate_buckets x WHERE x.updated_at < clock_timestamp()-interval '1 hour' LIMIT p_limit);
 GET DIAGNOSTICS n=ROW_COUNT;
 UPDATE public.gm_r62_rate_meta SET last_cleanup=clock_timestamp() WHERE id=1;
 RETURN n;
END $f$;

-- One call per request: takes one token from the network bucket and (when given) one from the credential bucket.
-- Returns {"allowed":true} or {"allowed":false,"retry_after":<seconds 1..3600>,"scope":"ip"|"cred"}.
-- A route without an enabled rule is allowed (the kill switch is rules.enabled=false). A denied request does not
-- consume a token (no lock-out spiral), and the credential bucket is not touched when the network bucket refuses.
CREATE FUNCTION public.gm_r62_rate_take(p_route text,p_ip_key text,p_cred_key text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE k record; r record; t double precision; ok boolean; won boolean;
BEGIN
 IF p_route IS NULL OR p_route !~ '^[a-z][a-z0-9_]{1,30}$'
  OR (p_ip_key IS NOT NULL AND p_ip_key !~ '^[0-9a-f]{32}$') OR (p_cred_key IS NOT NULL AND p_cred_key !~ '^[0-9a-f]{32}$') THEN
  RAISE EXCEPTION 'Invalid rate key' USING errcode='22023'; END IF;
 FOR k IN SELECT * FROM (VALUES (1,'ip',p_ip_key),(2,'cred',p_cred_key)) v(o,kind,key_hash) WHERE v.key_hash IS NOT NULL ORDER BY v.o LOOP
  SELECT * INTO r FROM public.gm_r62_rate_rules WHERE route=p_route AND kind=k.kind AND enabled;
  CONTINUE WHEN NOT FOUND;
  INSERT INTO public.gm_r62_rate_buckets AS b(route,kind,key_hash,tokens,last_allowed,updated_at)
  VALUES (p_route,k.kind,k.key_hash,r.capacity-1,true,clock_timestamp())
  ON CONFLICT (route,kind,key_hash) DO UPDATE SET
   tokens=CASE WHEN least(r.capacity::double precision,b.tokens+extract(epoch FROM clock_timestamp()-b.updated_at)*r.refill_per_min/60)>=1
               THEN least(r.capacity::double precision,b.tokens+extract(epoch FROM clock_timestamp()-b.updated_at)*r.refill_per_min/60)-1
               ELSE least(r.capacity::double precision,b.tokens+extract(epoch FROM clock_timestamp()-b.updated_at)*r.refill_per_min/60) END,
   last_allowed=least(r.capacity::double precision,b.tokens+extract(epoch FROM clock_timestamp()-b.updated_at)*r.refill_per_min/60)>=1,
   updated_at=clock_timestamp()
  RETURNING b.tokens,b.last_allowed INTO t,ok;
  IF NOT ok THEN
   RETURN jsonb_build_object('allowed',false,'scope',k.kind,
     'retry_after',least(3600,greatest(1,ceil((1-t)*60/r.refill_per_min)))::integer);
  END IF;
 END LOOP;
 -- Opportunistic cleanup, at most every 5 minutes, by exactly one caller (conditional update decides who).
 UPDATE public.gm_r62_rate_meta SET last_cleanup=clock_timestamp() WHERE id=1 AND last_cleanup<clock_timestamp()-interval '5 minutes'
 RETURNING true INTO won;
 IF won THEN PERFORM public.gm_r62_rate_cleanup(2000); END IF;
 RETURN jsonb_build_object('allowed',true);
END $f$;

-- Read-only view for the operator (counts only; no key is useful without the Edge secret anyway).
CREATE FUNCTION public.gm_r62_rate_stats() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
 SELECT jsonb_build_object('rows',(SELECT count(*) FROM public.gm_r62_rate_buckets),
  'limited_now',(SELECT count(*) FROM public.gm_r62_rate_buckets WHERE NOT last_allowed AND updated_at>clock_timestamp()-interval '10 minutes'),
  'by_route',COALESCE((SELECT jsonb_object_agg(route||':'||kind,n) FROM (SELECT route,kind,count(*) n FROM public.gm_r62_rate_buckets
     WHERE NOT last_allowed AND updated_at>clock_timestamp()-interval '10 minutes' GROUP BY 1,2) s),'{}'::jsonb),
  'last_cleanup',(SELECT last_cleanup FROM public.gm_r62_rate_meta WHERE id=1))
$f$;

-- Performance: custom plans for the R58 analytics screen (see header). The function body is untouched.
DO $perf$ BEGIN
 IF to_regprocedure('public.gm_r58_analytics(uuid,uuid,integer)') IS NOT NULL THEN
  ALTER FUNCTION public.gm_r58_analytics(uuid,uuid,integer) SET plan_cache_mode = force_custom_plan;
 END IF;
END $perf$;

DO $acl$ DECLARE f regprocedure; BEGIN
 FOR f IN SELECT p.oid::regprocedure FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND p.proname LIKE 'gm\_r62\_%' LOOP
  EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated',f);
  EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role',f);
 END LOOP;
END $acl$;

DO $verify$ BEGIN
 IF (SELECT count(*) FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname LIKE 'gm\_r62\_%')<>3
  OR EXISTS(SELECT 1 FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND p.proname LIKE 'gm\_r62\_%'
     AND (has_function_privilege('anon',p.oid,'EXECUTE') OR has_function_privilege('authenticated',p.oid,'EXECUTE')))
  OR EXISTS(SELECT 1 FROM pg_class c WHERE c.relnamespace='public'::regnamespace AND c.relname LIKE 'gm\_r62\_%' AND c.relkind='r'
     AND (NOT c.relrowsecurity OR has_table_privilege('anon',c.oid,'SELECT') OR has_table_privilege('authenticated',c.oid,'SELECT')
          OR has_table_privilege('service_role',c.oid,'SELECT')))
  OR (SELECT relpersistence FROM pg_class WHERE oid='public.gm_r62_rate_buckets'::regclass)<>'u'
  OR EXISTS(SELECT 1 FROM public.gm_r62_rate_rules WHERE capacity/refill_per_min>60)
  OR (SELECT count(*) FROM public.gm_r62_rate_rules)<>19
  OR (to_regprocedure('public.gm_r58_analytics(uuid,uuid,integer)') IS NOT NULL AND NOT EXISTS(SELECT 1 FROM pg_proc
     WHERE oid='public.gm_r58_analytics(uuid,uuid,integer)'::regprocedure AND 'plan_cache_mode=force_custom_plan'=ANY(proconfig)))
  -- no column that could hold an address, a profile or a user
  OR EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name LIKE 'gm\_r62\_%'
     AND column_name ~ '(ip|addr|profile|user|actor|campaign|token)$' AND column_name<>'key_hash') THEN
  RAISE EXCEPTION 'R62 verify failed' USING errcode='55000'; END IF;
END $verify$;
COMMIT;
