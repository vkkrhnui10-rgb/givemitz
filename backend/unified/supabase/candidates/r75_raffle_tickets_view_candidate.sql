-- R75 candidate: raffle tickets you can SEE (read only). NOT APPLIED. Disposable PG first, then staging only after Hillel's "כן".
-- 2026-12-15, Claude. Needs S26 (gm_daily_surprise_claims = the tickets the R27/R29 draws pick from). Writes nothing.
--
--  * Participant: "יש לך היום X כרטיסים, סיכוי של Y%" and the run total, from the same rows the draw uses (one engine).
--  * Owner/staff: the table of every participant and how many tickets each holds (today, or the whole run), top 200.
--  * One new index (run_id, campaign_day) so "how many tickets today in this run" is an index range, not a table scan.
-- Note for the front end: in the demo a ticket is "an approved report"; on the server a ticket is a daily-surprise claim
-- (one per person per day, S26). The demo text must follow the server before launch, or R37 eligibility is extended.
BEGIN;
DO $guard$ BEGIN
 IF to_regclass('public.gm_daily_surprise_claims') IS NULL OR to_regclass('public.gm_campaign_staff') IS NULL THEN
  RAISE EXCEPTION 'R75_VERSION_DRIFT: S26 missing' USING errcode='55000'; END IF;
 IF to_regprocedure('public.gm_r75_my_tickets(uuid,uuid,uuid,text)') IS NOT NULL THEN RAISE EXCEPTION 'R75_VERSION_DRIFT: already applied' USING errcode='55000'; END IF;
END $guard$;

-- R29 already has (run_id, campaign_day, ...): only add the index where it is missing
DO $ix$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_indexes WHERE schemaname='public' AND tablename='gm_daily_surprise_claims' AND indexdef ~ '\(run_id, campaign_day') THEN
  CREATE INDEX gm_daily_surprise_run_day ON public.gm_daily_surprise_claims(run_id,campaign_day);
 END IF;
END $ix$;

CREATE FUNCTION public.gm_r75_my_tickets(p_campaign uuid, p_run uuid, p_profile uuid, p_credential_hash text) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $f$
DECLARE c public.campaigns%ROWTYPE; d date; mine_today integer; mine_total integer; all_today integer;
BEGIN
 IF p_campaign IS NULL OR p_run IS NULL OR p_profile IS NULL OR p_credential_hash IS NULL OR p_credential_hash !~ '^[a-f0-9]{64}$' THEN
  RAISE EXCEPTION 'Invalid request' USING errcode='22023'; END IF;
 SELECT ca.* INTO c FROM public.profile_credentials pc
  JOIN public.participant_profiles pp ON pp.id=pc.profile_id AND pp.archived_at IS NULL AND pp.campaign_id=p_campaign
  JOIN public.participations pa ON pa.run_id=p_run AND pa.profile_id=pp.id
  JOIN public.campaign_runs r ON r.id=p_run AND r.campaign_id=p_campaign
  JOIN public.campaigns ca ON ca.id=pp.campaign_id
  WHERE pc.profile_id=p_profile AND pc.token_hash=p_credential_hash AND pc.revoked_at IS NULL AND pc.expires_at>now() LIMIT 1;
 IF NOT FOUND THEN RAISE EXCEPTION 'Unauthorized profile' USING errcode='42501'; END IF;
 d:=(now() AT TIME ZONE coalesce(nullif(c.timezone,''),'Asia/Jerusalem'))::date;
 SELECT count(*) FILTER (WHERE campaign_day=d), count(*) INTO mine_today, mine_total FROM public.gm_daily_surprise_claims WHERE run_id=p_run AND profile_id=p_profile;
 SELECT count(*) INTO all_today FROM public.gm_daily_surprise_claims WHERE run_id=p_run AND campaign_day=d;
 RETURN jsonb_build_object('day',d,'today',mine_today,'total',mine_total,'all_today',all_today,
  'chance_today_pct',CASE WHEN all_today>0 THEN round(100.0*mine_today/all_today) ELSE 0 END);
END $f$;

-- owner/staff: everyone's tickets (p_day NULL = the whole run), most tickets first, capped at 200 rows + exact totals
CREATE FUNCTION public.gm_r75_ticket_table(p_user uuid, p_campaign uuid, p_run uuid, p_day date) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $f$
DECLARE rows_ jsonb; v_people integer; v_tickets integer;
BEGIN
 IF p_user IS NULL OR p_campaign IS NULL OR p_run IS NULL THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.campaigns ca JOIN public.organizations o ON o.id=ca.organization_id WHERE ca.id=p_campaign AND o.owner_id=p_user)
  AND NOT EXISTS(SELECT 1 FROM public.gm_campaign_staff s WHERE s.campaign_id=p_campaign AND s.user_id=p_user AND s.active) THEN
  RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.campaign_runs WHERE id=p_run AND campaign_id=p_campaign) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 WITH t AS (SELECT profile_id, count(*)::int AS n FROM public.gm_daily_surprise_claims
   WHERE run_id=p_run AND (p_day IS NULL OR campaign_day=p_day) GROUP BY profile_id)
 SELECT (SELECT count(*) FROM t), (SELECT coalesce(sum(n),0) FROM t),
  (SELECT coalesce(jsonb_agg(jsonb_build_object('name',pp.alias,'tickets',x.n) ORDER BY x.n DESC, pp.alias),'[]')
    FROM (SELECT * FROM t ORDER BY n DESC LIMIT 200) x JOIN public.participant_profiles pp ON pp.id=x.profile_id)
 INTO v_people, v_tickets, rows_;
 RETURN jsonb_build_object('day',p_day,'people',v_people,'tickets',v_tickets,'rows',rows_);
END $f$;

REVOKE ALL ON FUNCTION public.gm_r75_my_tickets(uuid,uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r75_my_tickets(uuid,uuid,uuid,text) TO service_role;
REVOKE ALL ON FUNCTION public.gm_r75_ticket_table(uuid,uuid,uuid,date) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r75_ticket_table(uuid,uuid,uuid,date) TO service_role;
COMMIT;
