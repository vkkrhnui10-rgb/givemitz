-- R83 CANDIDATE. Wider enrollment limit per network address (R62 'join','ip').
-- Why: a whole school, a youth-movement branch or an event hall often joins from ONE network address (one Wi-Fi, one NAT).
-- With 120 at once and 60 a minute after that, 400 people joining in the first minutes waited up to ~5 minutes.
-- New: 1000 at once, then 500 a minute. Joining still needs a one-time Turnstile token per join, and every campaign keeps
-- its own participant limit, so a flood still cannot pass; only real crowds on one network stop being refused.
-- Data only (one row of gm_r62_rate_rules); the Edge memory layer (abuse-guard.mjs RULES.join) carries the same numbers.
BEGIN;
DO $guard$ BEGIN
 IF to_regclass('public.gm_r62_rate_rules') IS NULL THEN RAISE EXCEPTION 'R83_VERSION_DRIFT: R62 missing' USING errcode='55000'; END IF;
 IF (SELECT capacity::text||'/'||refill_per_min::text FROM public.gm_r62_rate_rules WHERE route='join' AND kind='ip') IS DISTINCT FROM '120/60' THEN
  RAISE EXCEPTION 'R83_VERSION_DRIFT: join/ip is not the R62 value 120/60' USING errcode='55000'; END IF;
END $guard$;
UPDATE public.gm_r62_rate_rules SET capacity=1000, refill_per_min=500,
 note='enrollment per network: a whole school, branch or event hall joins together on one network; Turnstile and the campaign participant limit are the main guards'
 WHERE route='join' AND kind='ip';
COMMIT;
