-- R78 candidate: flexible raffle tickets. NOT APPLIED. Disposable PG first, then staging only after Hillel's "כן".
-- 2026-12-19, Claude. Needs R37 (final-draw pool) and R75 (index/guard style).
--
-- What a ticket is (decision 2026-12-19): a person can earn tickets from ANY task (the manager sets "tickets per step" on the task;
-- that already exists as missions.entries_per_step and is paid into reward_ledger when the report is approved) OR receive tickets
-- freely from the campaign manager as a reward, with a short reason.
--  * New: gm_r78_ticket_grants - an append-only ledger of manual grants (who, how many, why, by whom). Never edited, never deleted.
--  * New: gm_r78_grant     - the manager grants 1..100 tickets to one participant. Idempotent by request id. Audited.
--  * New: gm_r78_my_tickets   - participant: tickets by source (daily surprise / tasks / manager) + odds.
--  * New: gm_r78_ticket_table - manager/staff: every participant with the three sources and the total, top 200.
--  * Changed: gm_r37_raffle_entries gains a GRANT row kind so the final draw counts manual grants in the SAME pool and with the same
--    approved-rules switch as task tickets (FINAL_ENTRIES: TASK_REWARDS_AND_DAILY_BONUS). One engine, nothing else changes.
-- Limits: 100 tickets per grant, 1000 manual tickets per person per run, 500000 tickets per pool (existing R37 cap).
BEGIN;
DO $guard$ BEGIN
 IF to_regprocedure('public.gm_r37_raffle_entries(uuid,uuid,date,uuid[])') IS NULL OR to_regprocedure('public.gm_r37_task_final(uuid)') IS NULL
  OR to_regclass('public.gm_daily_surprise_claims') IS NULL OR to_regclass('public.gm_campaign_staff') IS NULL OR to_regclass('public.audit_events') IS NULL
  OR to_regclass('public.reward_ledger') IS NULL THEN
  RAISE EXCEPTION 'R78_VERSION_DRIFT: R37/S26 missing' USING errcode='55000'; END IF;
 IF to_regclass('public.gm_r78_ticket_grants') IS NOT NULL THEN RAISE EXCEPTION 'R78_VERSION_DRIFT: already applied' USING errcode='55000'; END IF;
END $guard$;

CREATE TABLE public.gm_r78_ticket_grants(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 campaign_id uuid NOT NULL REFERENCES public.campaigns(id) ON DELETE CASCADE,
 run_id uuid NOT NULL REFERENCES public.campaign_runs(id) ON DELETE CASCADE,
 profile_id uuid NOT NULL REFERENCES public.participant_profiles(id) ON DELETE CASCADE,
 request_id uuid NOT NULL,
 tickets smallint NOT NULL CHECK(tickets BETWEEN 1 AND 100),
 reason text NOT NULL CHECK(char_length(btrim(reason)) BETWEEN 1 AND 120),
 granted_by uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(campaign_id,request_id)
);
CREATE INDEX gm_r78_grants_run_profile ON public.gm_r78_ticket_grants(run_id,profile_id);
ALTER TABLE public.gm_r78_ticket_grants ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gm_r78_ticket_grants FROM PUBLIC,anon,authenticated;
CREATE TRIGGER gm_r78_grants_immutable BEFORE UPDATE OR DELETE ON public.gm_r78_ticket_grants FOR EACH ROW EXECUTE FUNCTION public.reject_ledger_mutation();

-- owner or active staff of the campaign (same rule as R75)
CREATE FUNCTION public.gm_r78_is_manager(p_user uuid,p_campaign uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path='' AS $f$
 SELECT p_user IS NOT NULL AND p_campaign IS NOT NULL AND (
  EXISTS(SELECT 1 FROM public.campaigns ca JOIN public.organizations o ON o.id=ca.organization_id WHERE ca.id=p_campaign AND o.owner_id=p_user)
  OR EXISTS(SELECT 1 FROM public.gm_campaign_staff s WHERE s.campaign_id=p_campaign AND s.user_id=p_user AND s.active));
$f$;

CREATE FUNCTION public.gm_r78_grant(p_actor uuid,p_campaign uuid,p_run uuid,p_profile uuid,p_tickets integer,p_reason text,p_request uuid) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $f$
DECLARE v_org uuid; v_row public.gm_r78_ticket_grants%ROWTYPE; v_total integer; v_reason text; v_replay boolean:=false;
BEGIN
 IF p_actor IS NULL OR p_campaign IS NULL OR p_run IS NULL OR p_profile IS NULL OR p_request IS NULL THEN RAISE EXCEPTION 'Invalid request' USING errcode='22023'; END IF;
 IF NOT public.gm_r78_is_manager(p_actor,p_campaign) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 IF p_tickets IS NULL OR p_tickets<1 OR p_tickets>100 THEN RAISE EXCEPTION 'Invalid ticket count' USING errcode='22023'; END IF;
 v_reason:=btrim(coalesce(p_reason,''));
 IF char_length(v_reason) NOT BETWEEN 1 AND 120 THEN RAISE EXCEPTION 'Reason required' USING errcode='22023'; END IF;
 SELECT ca.organization_id INTO v_org FROM public.campaign_runs r JOIN public.campaigns ca ON ca.id=r.campaign_id
  WHERE r.id=p_run AND r.campaign_id=p_campaign AND r.status NOT IN ('CANCELLED','ENDED') FOR SHARE OF r;
 IF NOT FOUND THEN RAISE EXCEPTION 'Run not open' USING errcode='55000'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.participations pa JOIN public.participant_profiles pp ON pp.id=pa.profile_id AND pp.archived_at IS NULL
   WHERE pa.run_id=p_run AND pa.profile_id=p_profile AND pp.campaign_id=p_campaign) THEN RAISE EXCEPTION 'Unknown participant' USING errcode='42501'; END IF;
 -- serialize grants per person so the 1000 cap cannot be passed by two parallel requests
 PERFORM pg_advisory_xact_lock(hashtextextended(p_run::text||p_profile::text,78));
 SELECT * INTO v_row FROM public.gm_r78_ticket_grants WHERE campaign_id=p_campaign AND request_id=p_request;
 IF FOUND THEN
  IF v_row.run_id<>p_run OR v_row.profile_id<>p_profile OR v_row.tickets<>p_tickets OR v_row.reason<>v_reason THEN
   RAISE EXCEPTION 'Request id reused' USING errcode='23505'; END IF;
  v_replay:=true;
 ELSE
  SELECT coalesce(sum(tickets),0) INTO v_total FROM public.gm_r78_ticket_grants WHERE run_id=p_run AND profile_id=p_profile;
  IF v_total+p_tickets>1000 THEN RAISE EXCEPTION 'Manual ticket limit reached' USING errcode='P2602'; END IF;
  INSERT INTO public.gm_r78_ticket_grants(campaign_id,run_id,profile_id,request_id,tickets,reason,granted_by)
   VALUES(p_campaign,p_run,p_profile,p_request,p_tickets,v_reason,p_actor) RETURNING * INTO v_row;
  INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata)
   VALUES(v_org,p_campaign,p_actor,'raffle.tickets.granted',p_profile,jsonb_build_object('request_id',p_request,'tickets',p_tickets,'run_id',p_run));
 END IF;
 SELECT coalesce(sum(tickets),0) INTO v_total FROM public.gm_r78_ticket_grants WHERE run_id=p_run AND profile_id=p_profile;
 RETURN jsonb_build_object('grant_id',v_row.id,'tickets',v_row.tickets,'manual_total',v_total,'already_granted',v_replay);
END $f$;

-- the final-draw pool: unchanged rows + GRANT rows (weighted, same switch as task tickets)
CREATE OR REPLACE FUNCTION public.gm_r37_raffle_entries(p_campaign uuid,p_run uuid,p_day date,p_excluded uuid[])
RETURNS TABLE(entry_id uuid,profile_id uuid,entry_kind text,entry_day date,weight bigint)
LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT t.id,t.profile_id,'BONUS'::text,t.campaign_day,1::bigint
 FROM public.gm_daily_surprise_claims t
 WHERE t.campaign_id=p_campaign AND t.run_id=p_run AND (p_day IS NULL OR t.campaign_day=p_day)
  AND NOT(t.profile_id=ANY(p_excluded))
 UNION ALL
 SELECT l.id,l.profile_id,'TASK'::text,NULL::date,l.amount
 FROM public.reward_ledger l
 JOIN public.submissions s ON s.id=l.submission_id AND s.campaign_id=l.campaign_id AND s.run_id=l.run_id AND s.profile_id=l.profile_id
 WHERE p_day IS NULL AND public.gm_r37_task_final(p_campaign)
  AND l.campaign_id=p_campaign AND l.run_id=p_run AND l.amount>0 AND s.status='APPROVED'
  AND NOT(l.profile_id=ANY(p_excluded))
 UNION ALL
 SELECT g.id,g.profile_id,'GRANT'::text,NULL::date,g.tickets::bigint
 FROM public.gm_r78_ticket_grants g
 WHERE p_day IS NULL AND public.gm_r37_task_final(p_campaign)
  AND g.campaign_id=p_campaign AND g.run_id=p_run
  AND NOT(g.profile_id=ANY(p_excluded));
$$;

-- participant view: three sources, the total, and the odds in the final pool (when the approved rules count task/manager tickets)
CREATE FUNCTION public.gm_r78_my_tickets(p_campaign uuid,p_run uuid,p_profile uuid,p_credential_hash text) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $f$
DECLARE c public.campaigns%ROWTYPE; v_final boolean; b int; t bigint; m int; all_b int; all_t bigint; all_m int; mine bigint; pool bigint; reasons jsonb;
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
 v_final:=public.gm_r37_task_final(p_campaign);
 SELECT count(*)::int INTO b FROM public.gm_daily_surprise_claims WHERE run_id=p_run AND profile_id=p_profile;
 SELECT coalesce(sum(l.amount),0) INTO t FROM public.reward_ledger l
  JOIN public.submissions s ON s.id=l.submission_id AND s.campaign_id=l.campaign_id AND s.run_id=l.run_id AND s.profile_id=l.profile_id
  WHERE l.run_id=p_run AND l.profile_id=p_profile AND l.amount>0 AND s.status='APPROVED';
 SELECT coalesce(sum(tickets),0)::int INTO m FROM public.gm_r78_ticket_grants WHERE run_id=p_run AND profile_id=p_profile;
 SELECT coalesce(jsonb_agg(jsonb_build_object('tickets',x.tickets,'reason',x.reason,'at',x.created_at) ORDER BY x.created_at DESC),'[]') INTO reasons
  FROM (SELECT tickets,reason,created_at FROM public.gm_r78_ticket_grants WHERE run_id=p_run AND profile_id=p_profile ORDER BY created_at DESC LIMIT 20) x;
 SELECT count(*)::int INTO all_b FROM public.gm_daily_surprise_claims WHERE run_id=p_run;
 SELECT coalesce(sum(l.amount),0) INTO all_t FROM public.reward_ledger l
  JOIN public.submissions s ON s.id=l.submission_id AND s.campaign_id=l.campaign_id AND s.run_id=l.run_id AND s.profile_id=l.profile_id
  WHERE l.run_id=p_run AND l.amount>0 AND s.status='APPROVED';
 SELECT coalesce(sum(tickets),0)::int INTO all_m FROM public.gm_r78_ticket_grants WHERE run_id=p_run;
 -- odds follow what the final draw really counts: daily always, task + manager only when the approved rules say so
 mine:=b+CASE WHEN v_final THEN t+m ELSE 0 END;
 pool:=all_b+CASE WHEN v_final THEN all_t+all_m ELSE 0 END;
 RETURN jsonb_build_object('daily',b,'tasks',t,'manager',m,'total',b+t+m,'counts_in_final',v_final,
  'final_tickets',mine,'final_pool',pool,'chance_pct',CASE WHEN pool>0 THEN round(100.0*mine/pool,1) ELSE 0 END,'grants',reasons);
END $f$;

-- manager/staff table
CREATE FUNCTION public.gm_r78_ticket_table(p_user uuid,p_campaign uuid,p_run uuid,p_query text DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $f$
DECLARE rows_ jsonb; v_people int; v_tickets bigint; v_final boolean; v_q text:=nullif(btrim(coalesce(p_query,'')),'');
BEGIN
 IF v_q IS NOT NULL AND char_length(v_q)>40 THEN RAISE EXCEPTION 'Invalid request' USING errcode='22023'; END IF;
 IF NOT public.gm_r78_is_manager(p_user,p_campaign) OR p_run IS NULL THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.campaign_runs WHERE id=p_run AND campaign_id=p_campaign) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 v_final:=public.gm_r37_task_final(p_campaign);
 WITH d AS (SELECT profile_id,count(*)::bigint n FROM public.gm_daily_surprise_claims WHERE run_id=p_run GROUP BY 1),
 k AS (SELECT l.profile_id,sum(l.amount)::bigint n FROM public.reward_ledger l
        JOIN public.submissions s ON s.id=l.submission_id AND s.campaign_id=l.campaign_id AND s.run_id=l.run_id AND s.profile_id=l.profile_id
        WHERE l.run_id=p_run AND l.amount>0 AND s.status='APPROVED' GROUP BY 1),
 g AS (SELECT profile_id,sum(tickets)::bigint n FROM public.gm_r78_ticket_grants WHERE run_id=p_run GROUP BY 1),
 u AS (SELECT pa.profile_id, coalesce(d.n,0) daily, coalesce(k.n,0) tasks, coalesce(g.n,0) manager, coalesce(d.n,0)+coalesce(k.n,0)+coalesce(g.n,0) total, pp.alias
       FROM public.participations pa JOIN public.participant_profiles pp ON pp.id=pa.profile_id AND pp.archived_at IS NULL AND pp.campaign_id=p_campaign
       LEFT JOIN d ON d.profile_id=pa.profile_id LEFT JOIN k ON k.profile_id=pa.profile_id LEFT JOIN g ON g.profile_id=pa.profile_id
       WHERE pa.run_id=p_run AND (v_q IS NULL OR pp.alias ILIKE replace(replace(replace(v_q,'\','\\'),'%','\%'),'_','\_')||'%'))
 SELECT (SELECT count(*) FROM u),(SELECT coalesce(sum(total),0) FROM u),
  (SELECT coalesce(jsonb_agg(jsonb_build_object('profile_id',x.profile_id,'name',x.alias,'daily',x.daily,'tasks',x.tasks,'manager',x.manager,'total',x.total)
        ORDER BY x.total DESC,x.alias,x.profile_id),'[]')
   FROM (SELECT * FROM u ORDER BY total DESC,alias,profile_id LIMIT 200) x)
 INTO v_people,v_tickets,rows_;
 RETURN jsonb_build_object('people',v_people,'tickets',v_tickets,'counts_in_final',v_final,'rows',rows_);
END $f$;

REVOKE ALL ON FUNCTION public.gm_r78_is_manager(uuid,uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.gm_r78_grant(uuid,uuid,uuid,uuid,integer,text,uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.gm_r78_my_tickets(uuid,uuid,uuid,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.gm_r78_ticket_table(uuid,uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r78_is_manager(uuid,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.gm_r78_grant(uuid,uuid,uuid,uuid,integer,text,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.gm_r78_my_tickets(uuid,uuid,uuid,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.gm_r78_ticket_table(uuid,uuid,uuid,text) TO service_role;
COMMIT;
