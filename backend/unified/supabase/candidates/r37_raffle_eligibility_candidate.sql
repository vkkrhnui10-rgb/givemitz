-- R37 local-only candidate; do not deploy. Requires R36. No new balances or services.
BEGIN;
-- Opt-in is in the frozen R27 rules, only for multi-prize final plans.
CREATE FUNCTION public.gm_r37_task_final(p_campaign uuid) RETURNS boolean
LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE rules text; approved_hash text;
BEGIN
 SELECT s.rules_text,a.terms_sha256 INTO rules,approved_hash
 FROM public.gm_r36_final_plans f JOIN public.gm_r27_raffle_approvals a USING(campaign_id)
 LEFT JOIN public.gm_campaign_story s USING(campaign_id) WHERE f.campaign_id=p_campaign;
 IF NOT FOUND THEN RETURN false;END IF;
 IF rules IS NULL OR encode(extensions.digest(convert_to(rules,'UTF8'),'sha256'),'hex') IS DISTINCT FROM approved_hash THEN RAISE EXCEPTION 'Approved raffle rules mismatch' USING errcode='23514';END IF;
 RETURN 'FINAL_ENTRIES: TASK_REWARDS_AND_DAILY_BONUS'=ANY(string_to_array(replace(rules,E'\r\n',E'\n'),E'\n'));
END $$;
-- One weighted row per source record, NOT one row per earned ticket. Daily is unchanged.
CREATE FUNCTION public.gm_r37_raffle_entries(p_campaign uuid,p_run uuid,p_day date,p_excluded uuid[])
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
  AND NOT(l.profile_id=ANY(p_excluded));
$$;
-- Shared unbiased 64-bit selection. Bounds and deterministic order preserved for legacy bonus pools.
CREATE FUNCTION public.gm_raffle_pick_entry(p_campaign uuid,p_run uuid,p_day date,p_excluded uuid[])
RETURNS TABLE(ticket_id uuid,winner_profile uuid,eligible_tickets integer,selected_index integer,entropy bytea,entry_kind text,entry_ordinal bigint)
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE n numeric; lim numeric; sample numeric; k integer;
BEGIN
 IF p_campaign IS NULL OR p_run IS NULL OR p_excluded IS NULL OR array_position(p_excluded,NULL::uuid) IS NOT NULL OR cardinality(p_excluded)>50 THEN RAISE EXCEPTION 'Invalid ticket scope' USING errcode='22023';END IF;
 SELECT coalesce(sum(e.weight),0) INTO n FROM public.gm_r37_raffle_entries(p_campaign,p_run,p_day,p_excluded) e;
 IF n>500000 THEN RAISE EXCEPTION 'Too many tickets' USING errcode='23514';END IF;
 IF n=0 THEN RETURN;END IF;
 lim:=floor(18446744073709551616::numeric/n)*n;
 LOOP
  entropy:=extensions.gen_random_bytes(8);sample:=0;
  FOR k IN 0..7 LOOP sample:=sample*256+get_byte(entropy,k);END LOOP;
  EXIT WHEN sample<lim;
 END LOOP;
 eligible_tickets:=n::integer;selected_index:=mod(sample,n)::integer;
 SELECT e.entry_id,e.profile_id,e.entry_kind,(selected_index-(e.upper_bound-e.weight))::bigint
 INTO ticket_id,winner_profile,entry_kind,entry_ordinal
 FROM (SELECT q.*,sum(q.weight) OVER (ORDER BY q.profile_id,q.entry_kind,q.entry_day,q.entry_id ROWS UNBOUNDED PRECEDING) upper_bound
       FROM public.gm_r37_raffle_entries(p_campaign,p_run,p_day,p_excluded) q) e
 WHERE e.upper_bound>selected_index ORDER BY e.upper_bound LIMIT 1;
 IF ticket_id IS NULL OR entry_ordinal<0 THEN RAISE EXCEPTION 'Ticket lookup failed' USING errcode='40001';END IF;
 RETURN NEXT;
END $$;
-- Legacy callers retain the old return type. The legacy final draw cannot coexist with a multi-plan.
CREATE OR REPLACE FUNCTION public.gm_raffle_pick_ticket(p_campaign uuid,p_run uuid,p_day date,p_excluded uuid[])
RETURNS TABLE(ticket_id uuid,winner_profile uuid,eligible_tickets integer,selected_index integer,entropy bytea)
LANGUAGE sql SET search_path='' AS $$
 SELECT e.ticket_id,e.winner_profile,e.eligible_tickets,e.selected_index,e.entropy
 FROM public.gm_raffle_pick_entry(p_campaign,p_run,p_day,p_excluded) e;
$$;
CREATE OR REPLACE FUNCTION public.gm_raffle_pick_awards(p_campaign uuid,p_run uuid,p_day date,p_prizes jsonb) RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE prize text; winners uuid[]:=ARRAY[]::uuid[]; awards jsonb:='[]'; n integer; idx integer; entropy bytea; ticket uuid; profile uuid; alias_text text; kind text; ordinal bigint;
BEGIN
 IF p_campaign IS NULL OR p_run IS NULL OR p_prizes IS NULL OR jsonb_typeof(p_prizes)<>'array' THEN RAISE EXCEPTION 'Invalid award scope' USING errcode='22023';END IF;
 IF jsonb_array_length(p_prizes) NOT BETWEEN 1 AND 50 THEN RAISE EXCEPTION 'Invalid prizes' USING errcode='22023';END IF;
 FOR prize IN SELECT value FROM jsonb_array_elements_text(p_prizes) WITH ORDINALITY x(value,ord) ORDER BY ord LOOP
  SELECT pick.ticket_id,pick.winner_profile,pick.eligible_tickets,pick.selected_index,pick.entropy,pick.entry_kind,pick.entry_ordinal INTO ticket,profile,n,idx,entropy,kind,ordinal
  FROM public.gm_raffle_pick_entry(p_campaign,p_run,p_day,winners) pick;
  IF NOT FOUND THEN awards:=awards||jsonb_build_array(jsonb_build_object('prize',prize,'state','UNAWARDED'));CONTINUE;END IF;
  SELECT pp.alias INTO alias_text FROM public.participant_profiles pp WHERE pp.id=profile AND pp.campaign_id=p_campaign;
  winners:=array_append(winners,profile);
  awards:=awards||jsonb_build_array(jsonb_build_object('prize',prize,'state','AWARDED','winner_alias',alias_text,'eligible_tickets',n,'selected_index',idx,'entropy_hex',encode(entropy,'hex'))||CASE WHEN kind='TASK' THEN jsonb_build_object('winning_reward_id',ticket,'winning_reward_ordinal',ordinal) ELSE jsonb_build_object('winning_claim_id',ticket) END);
 END LOOP;
 RETURN awards;
END $$;
CREATE OR REPLACE FUNCTION public.gm_r36_final_draw(p_actor uuid,p_campaign uuid,p_run uuid,p_request uuid) RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE c public.campaigns%ROWTYPE;r public.campaign_runs%ROWTYPE; plan jsonb; h text; result public.gm_r36_final_results%ROWTYPE; awards jsonb; replay boolean:=false;
BEGIN
 IF p_actor IS NULL OR p_campaign IS NULL OR p_run IS NULL OR p_request IS NULL THEN RAISE EXCEPTION 'Invalid draw' USING errcode='22023';END IF;
 IF NOT public.gm_s46_actor_allowed(p_actor) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('givemitz:campaign:'||p_campaign::text,16016));
 SELECT ca.* INTO c FROM public.campaigns ca JOIN public.organizations o ON o.id=ca.organization_id WHERE ca.id=p_campaign AND o.owner_id=p_actor FOR UPDATE OF ca;
 IF NOT FOUND OR c.status NOT IN ('FREE_ACTIVE','LIVE','ENDED') THEN RAISE EXCEPTION 'Campaign unavailable' USING errcode='42501';END IF;
 SELECT * INTO r FROM public.campaign_runs WHERE id=p_run AND campaign_id=p_campaign FOR UPDATE;
 IF NOT FOUND OR r.status='CANCELLED' THEN RAISE EXCEPTION 'Run unavailable' USING errcode='42501';END IF;
 SELECT f.prizes,a.terms_sha256 INTO plan,h FROM public.gm_r36_final_plans f JOIN public.gm_r27_raffle_approvals a USING(campaign_id) WHERE f.campaign_id=p_campaign;
 IF plan IS NULL THEN RAISE EXCEPTION 'Final plan not approved' USING errcode='23514';END IF;
 SELECT * INTO result FROM public.gm_r36_final_results WHERE campaign_id=p_campaign;
 IF FOUND THEN
  IF result.request_id IS DISTINCT FROM p_request OR result.run_id IS DISTINCT FROM p_run THEN RAISE EXCEPTION 'Final already drawn' USING errcode='23505';END IF;
  awards:=result.awards;replay:=true;
 ELSE
  IF clock_timestamp()<r.ends_at OR public.gm_effective_campaign_modules(p_campaign)->>'random_raffle' IS DISTINCT FROM 'true' OR EXISTS(SELECT 1 FROM public.gm_raffle_draws WHERE campaign_id=p_campaign) THEN RAISE EXCEPTION 'Final draw unavailable' USING errcode='23514';END IF;
  -- Do not silently omit unresolved daily prizes. Every approved day needs a receipt.
  IF EXISTS(SELECT 1 FROM public.gm_r29_daily_plans d CROSS JOIN LATERAL jsonb_object_keys(d.schedule) AS k(day) WHERE d.campaign_id=p_campaign AND NOT EXISTS(SELECT 1 FROM public.gm_r29_daily_results dr WHERE dr.campaign_id=p_campaign AND dr.run_id=p_run AND dr.campaign_day=k.day::date)) THEN RAISE EXCEPTION 'Daily draws unresolved' USING errcode='23514';END IF;
  IF public.gm_r37_task_final(p_campaign) AND EXISTS(SELECT 1 FROM public.submissions WHERE campaign_id=p_campaign AND run_id=p_run AND status='PENDING') THEN RAISE EXCEPTION 'Pending reports affect final eligibility' USING errcode='23514';END IF;
  awards:=public.gm_raffle_pick_awards(p_campaign,p_run,NULL,plan);
  INSERT INTO public.gm_r36_final_results(campaign_id,run_id,request_id,requested_by,awards) VALUES(p_campaign,p_run,p_request,p_actor,awards);
  INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata) VALUES(c.organization_id,p_campaign,p_actor,'raffle.final.drawn',p_run,jsonb_build_object('request_id',p_request,'prizes',jsonb_array_length(awards),'terms_sha256',h));
 END IF;
 RETURN jsonb_build_object('campaign_id',p_campaign,'run_id',p_run,'request_id',p_request,'prizes',plan,'terms_sha256',h,'awards',awards,'already_drawn',replay);
END $$;

CREATE OR REPLACE FUNCTION public.gm_participant_ticket_wallet(
 p_run uuid,p_profile uuid,p_credential_hash text
) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_flags jsonb;v_ticket_count integer;v_current_day date;v_today_claimed boolean;v_campaign uuid;v_run public.campaign_runs%ROWTYPE;v_earned numeric;v_state text;v_base jsonb;
BEGIN
 IF p_run IS NULL OR p_profile IS NULL OR p_credential_hash IS NULL OR
  p_credential_hash !~ '^[a-f0-9]{64}$' THEN
  RAISE EXCEPTION 'Invalid profile credential' USING errcode='42501';END IF;
 PERFORM public.gm_participant_progress(p_run,p_profile,p_credential_hash);
 SELECT public.gm_effective_campaign_modules(c.id),
        (clock_timestamp() at time zone c.timezone)::date,c.id
 INTO v_flags,v_current_day,v_campaign
 FROM public.campaign_runs r
 JOIN public.campaigns c ON c.id=r.campaign_id
 JOIN public.participant_profiles p ON p.id=p_profile AND p.campaign_id=c.id
 WHERE r.id=p_run AND p.archived_at IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Unauthorized campaign profile' USING errcode='42501';END IF;
 IF (v_flags->>'private_progress')::boolean IS DISTINCT FROM true OR
    (v_flags->>'raffle_tickets')::boolean IS DISTINCT FROM true THEN
  RETURN jsonb_build_object('available',false,'reason','MODULE_DISABLED');END IF;
 SELECT count(*),coalesce(bool_or(campaign_day=v_current_day),false)
 INTO v_ticket_count,v_today_claimed
 FROM public.gm_daily_surprise_claims
 WHERE run_id=p_run AND profile_id=p_profile;
 v_base:=jsonb_build_object('available',true,'issued_tickets',v_ticket_count,
   'claimed_today',v_today_claimed,'campaign_day',v_current_day,
    'tickets_are_draw_entries_only',true);
 IF NOT public.gm_r37_task_final(v_campaign) THEN RETURN v_base;END IF;
 SELECT * INTO v_run FROM public.campaign_runs WHERE id=p_run AND campaign_id=v_campaign;
 SELECT coalesce(sum(l.amount),0) INTO v_earned FROM public.reward_ledger l
 JOIN public.submissions s ON s.id=l.submission_id AND s.campaign_id=l.campaign_id AND s.run_id=l.run_id AND s.profile_id=l.profile_id
 WHERE l.campaign_id=v_campaign AND l.run_id=p_run AND l.profile_id=p_profile AND s.status='APPROVED';
 -- A final draw consumes the entire pool for that run. Daily bonus may also be used in final by policy.
 v_state:=CASE WHEN v_run.status='CANCELLED' THEN 'CANCELLED'
  WHEN EXISTS(SELECT 1 FROM public.gm_r36_final_results WHERE campaign_id=v_campaign AND run_id=p_run) THEN 'DRAWN'
  WHEN statement_timestamp()>=v_run.ends_at THEN 'AWAITING_DRAW' ELSE 'NOT_DRAWN' END;
 RETURN v_base||jsonb_build_object('final_entries',jsonb_build_object('earned',v_earned::text,'bonus',v_ticket_count,
  'issued',(v_earned+v_ticket_count)::text,'remaining',CASE WHEN v_state IN ('DRAWN','CANCELLED') THEN '0' ELSE (v_earned+v_ticket_count)::text END,'state',v_state));
END $$;
CREATE OR REPLACE FUNCTION public.gm_r21_result_snapshot(p_actor uuid,p_campaign uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' SET timezone='UTC' AS $$
DECLARE c public.campaigns%ROWTYPE;r public.campaign_runs%ROWTYPE;result jsonb;
BEGIN
 IF NOT public.gm_s46_actor_allowed(p_actor) OR NOT public.gm_s42_owner(p_actor,p_campaign) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501';END IF;
 SELECT * INTO c FROM public.campaigns WHERE id=p_campaign;
 SELECT * INTO r FROM public.campaign_runs WHERE campaign_id=p_campaign ORDER BY created_at DESC,id DESC LIMIT 1;
 IF r.id IS NULL OR c.status NOT IN ('FREE_ACTIVE','LIVE','ENDED') OR r.status='CANCELLED' OR r.ends_at>statement_timestamp() THEN RETURN NULL;END IF;
 SELECT jsonb_build_object('schema',1,'campaign_id',c.id,'run_id',r.id,'ends_at',r.ends_at,'competition',c.competition_mode,'config_revision',c.config_revision,
 'pending',(SELECT count(*) FROM public.submissions WHERE campaign_id=c.id AND run_id=r.id AND status='PENDING'),
 'approved',(SELECT count(*) FROM public.submissions WHERE campaign_id=c.id AND run_id=r.id AND status='APPROVED'),
 'rejected',(SELECT count(*) FROM public.submissions WHERE campaign_id=c.id AND run_id=r.id AND status='REJECTED'),
 'participants',(SELECT count(*) FROM public.participations WHERE campaign_id=c.id AND run_id=r.id),
 'points',(SELECT coalesce(sum(amount),0)::text FROM public.gm_effective_score_ledger WHERE campaign_id=c.id AND run_id=r.id),
 'score_entries',(SELECT count(*) FROM public.gm_effective_score_ledger WHERE campaign_id=c.id AND run_id=r.id),
 'impact',(SELECT coalesce(jsonb_object_agg(unit,total::text),'{}') FROM (SELECT unit,sum(amount) total FROM public.impact_ledger WHERE campaign_id=c.id AND run_id=r.id GROUP BY unit) s),
 'groups',public.gm_group_totals(c.id,r.id)) INTO result;
 IF EXISTS(SELECT 1 FROM public.gm_r27_raffle_approvals WHERE campaign_id=c.id) THEN
  result:=result||jsonb_build_object('raffle_ready',
   NOT EXISTS(SELECT 1 FROM public.gm_r29_daily_plans d CROSS JOIN LATERAL jsonb_object_keys(d.schedule) k(day)
    WHERE d.campaign_id=c.id AND NOT EXISTS(SELECT 1 FROM public.gm_r29_daily_results dr WHERE dr.campaign_id=c.id AND dr.run_id=r.id AND dr.campaign_day=k.day::date))
   AND CASE WHEN EXISTS(SELECT 1 FROM public.gm_r36_final_plans WHERE campaign_id=c.id)
    THEN EXISTS(SELECT 1 FROM public.gm_r36_final_results WHERE campaign_id=c.id AND run_id=r.id)
    ELSE EXISTS(SELECT 1 FROM public.gm_raffle_draws WHERE campaign_id=c.id AND run_id=r.id) END);
 END IF;
 -- Only group score leaders, never prize recipients. All positive-score ties retained.
 RETURN result||jsonb_build_object('group_score_leaders',CASE WHEN c.competition_mode IN ('group','both') THEN (SELECT coalesce(jsonb_agg(g->>'id' ORDER BY g->>'id'),'[]') FROM jsonb_array_elements(result->'groups') g WHERE (g->>'points')::numeric>0 AND (g->>'points')::numeric=(SELECT max((x->>'points')::numeric) FROM jsonb_array_elements(result->'groups') x)) ELSE '[]'::jsonb END);
END $$;
CREATE OR REPLACE FUNCTION public.gm_r21_results(p_actor uuid,p_campaign uuid,p_action text,p_request uuid,p_digest text,p_version integer) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' SET timezone='UTC' AS $$
DECLARE snap jsonb;h text;last_row public.gm_r21_result_certificates%ROWTYPE;replay public.gm_r21_result_certificates%ROWTYPE;v integer;
BEGIN
 IF NOT public.gm_s46_actor_allowed(p_actor) OR NOT public.gm_s42_owner(p_actor,p_campaign) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501';END IF;
 IF p_action IS NULL OR p_action NOT IN ('preview','approve') THEN RAISE EXCEPTION 'Invalid action' USING errcode='22023';END IF;
 IF p_action='approve' THEN
  IF p_request IS NULL OR p_digest IS NULL OR p_digest !~ '^[0-9a-f]{64}$' OR p_version IS NULL OR p_version NOT BETWEEN 0 AND 2147483646 THEN RAISE EXCEPTION 'Invalid approval' USING errcode='22023';END IF;
  -- Serialize certificates and campaign lifecycle changes that use this existing lock.
  PERFORM pg_advisory_xact_lock(hashtextextended('givemitz:campaign:'||p_campaign::text,16016));
  SELECT * INTO replay FROM public.gm_r21_result_certificates WHERE campaign_id=p_campaign AND request_id=p_request;
  IF FOUND AND (replay.digest<>p_digest OR replay.version<>p_version+1 OR replay.approved_by<>p_actor) THEN RAISE EXCEPTION 'Request conflict' USING errcode='23514';END IF;
 END IF;
 SELECT * INTO last_row FROM public.gm_r21_result_certificates WHERE campaign_id=p_campaign ORDER BY version DESC LIMIT 1;
 v:=coalesce(last_row.version,0);
 snap:=public.gm_r21_result_snapshot(p_actor,p_campaign);
 h:=CASE WHEN snap IS NULL THEN NULL ELSE encode(sha256(convert_to(snap::text,'UTF8')),'hex') END;
 IF p_action='approve' AND replay.request_id IS NULL THEN
  IF snap IS NULL OR (snap->>'pending')::bigint<>0 OR coalesce((snap->>'raffle_ready')::boolean,true) IS NOT TRUE OR h IS DISTINCT FROM p_digest OR v<>p_version OR h=last_row.digest THEN RAISE EXCEPTION 'Results changed or pending' USING errcode='23514';END IF;
  INSERT INTO public.gm_r21_result_certificates(campaign_id,version,request_id,approved_by,digest,payload) VALUES(p_campaign,v+1,p_request,p_actor,h,snap) RETURNING * INTO last_row;
  v:=last_row.version;
 END IF;
 RETURN jsonb_build_object('snapshot',snap,'digest',h,'version',v,'eligible',coalesce((snap->>'pending')::bigint=0 AND coalesce((snap->>'raffle_ready')::boolean,true),false),
 'certificate',CASE WHEN last_row.version IS NULL THEN NULL ELSE jsonb_build_object('version',last_row.version,'digest',last_row.digest,'approved_at',last_row.approved_at,'payload',last_row.payload) END,
 'current_matches_certificate',coalesce(h=last_row.digest,false),'replayed',replay.request_id IS NOT NULL,
 'approved_request_version',CASE WHEN replay.request_id IS NOT NULL THEN replay.version WHEN p_action='approve' THEN v ELSE NULL END,
 'public_final',false);
END $$;
-- Internal helpers only, no grants to browser roles. Existing RPC ACLs retained on replacement.
REVOKE ALL ON FUNCTION public.gm_r37_task_final(uuid),public.gm_r37_raffle_entries(uuid,uuid,date,uuid[]),public.gm_raffle_pick_entry(uuid,uuid,date,uuid[]) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.gm_r37_task_final(uuid),public.gm_r37_raffle_entries(uuid,uuid,date,uuid[]),public.gm_raffle_pick_entry(uuid,uuid,date,uuid[]) TO service_role;
COMMIT;
