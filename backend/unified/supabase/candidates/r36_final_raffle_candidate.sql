-- Local acceptance candidate only. No hosted apply. Reuse R27 picker and R29 policy.
BEGIN;
CREATE TABLE public.gm_r36_final_plans (
 campaign_id uuid PRIMARY KEY REFERENCES public.gm_r27_raffle_approvals(campaign_id) ON DELETE RESTRICT,
 prizes jsonb NOT NULL CHECK(jsonb_typeof(prizes)='array' AND jsonb_array_length(prizes) BETWEEN 2 AND 50),
 approved_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
 approved_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE public.gm_r36_final_results (
 campaign_id uuid PRIMARY KEY REFERENCES public.gm_r36_final_plans(campaign_id) ON DELETE RESTRICT,
 run_id uuid NOT NULL UNIQUE,
 request_id uuid NOT NULL,
 requested_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
 awards jsonb NOT NULL CHECK(jsonb_typeof(awards)='array' AND jsonb_array_length(awards) BETWEEN 2 AND 50),
 drawn_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY(run_id,campaign_id) REFERENCES public.campaign_runs(id,campaign_id) ON DELETE RESTRICT
);
ALTER TABLE public.gm_r36_final_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gm_r36_final_results ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gm_r36_final_plans,public.gm_r36_final_results FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT ON public.gm_r36_final_plans,public.gm_r36_final_results TO service_role;
CREATE TRIGGER gm_r36_plans_immutable BEFORE UPDATE OR DELETE ON public.gm_r36_final_plans FOR EACH ROW EXECUTE FUNCTION public.reject_ledger_mutation();
CREATE TRIGGER gm_r36_results_immutable BEFORE UPDATE OR DELETE ON public.gm_r36_final_results FOR EACH ROW EXECUTE FUNCTION public.reject_ledger_mutation();
-- One shared award loop. Callers own auth, closed eligibility, immutable plan and locks.
CREATE FUNCTION public.gm_raffle_pick_awards(p_campaign uuid,p_run uuid,p_day date,p_prizes jsonb) RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE prize text; winners uuid[]:=ARRAY[]::uuid[]; awards jsonb:='[]'; n integer; idx integer; entropy bytea; ticket uuid; profile uuid; alias_text text;
BEGIN
 IF p_campaign IS NULL OR p_run IS NULL OR p_prizes IS NULL OR jsonb_typeof(p_prizes)<>'array' THEN RAISE EXCEPTION 'Invalid award scope' USING errcode='22023';END IF;
 IF jsonb_array_length(p_prizes) NOT BETWEEN 1 AND 50 THEN RAISE EXCEPTION 'Invalid prizes' USING errcode='22023';END IF;
 FOR prize IN SELECT value FROM jsonb_array_elements_text(p_prizes) WITH ORDINALITY x(value,ord) ORDER BY ord LOOP
  SELECT pick.ticket_id,pick.winner_profile,pick.eligible_tickets,pick.selected_index,pick.entropy INTO ticket,profile,n,idx,entropy
  FROM public.gm_raffle_pick_ticket(p_campaign,p_run,p_day,winners) pick;
  IF NOT FOUND THEN awards:=awards||jsonb_build_array(jsonb_build_object('prize',prize,'state','UNAWARDED'));CONTINUE;END IF;
  SELECT pp.alias INTO alias_text FROM public.participant_profiles pp WHERE pp.id=profile AND pp.campaign_id=p_campaign;
  winners:=array_append(winners,profile);
  awards:=awards||jsonb_build_array(jsonb_build_object('prize',prize,'state','AWARDED','winning_claim_id',ticket,'winner_alias',alias_text,'eligible_tickets',n,'selected_index',idx,'entropy_hex',encode(entropy,'hex')));
 END LOOP;
 RETURN awards;
END $$;
-- Approval is atomic with the existing R27 operator/rules approval; first prize matches legacy approval.
-- The final ordered list must already appear in the frozen public rules as a literal line.
CREATE FUNCTION public.gm_r36_approve_final(p_actor uuid,p_campaign uuid,p_prizes jsonb,p_terms text) RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE c public.campaigns%ROWTYPE; old_plan jsonb; line text; prize text; approved jsonb;
BEGIN
 PERFORM public.gm_s46_operator(p_actor);
 IF p_prizes IS NULL OR jsonb_typeof(p_prizes)<>'array' OR octet_length(p_prizes::text)>8000 OR p_terms IS NULL THEN RAISE EXCEPTION 'Invalid final plan' USING errcode='22023';END IF;
 IF jsonb_array_length(p_prizes) NOT BETWEEN 2 AND 50 OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_prizes) x WHERE jsonb_typeof(x)<>'string') THEN RAISE EXCEPTION 'Invalid final prizes' USING errcode='22023';END IF;
 FOR prize IN SELECT value FROM jsonb_array_elements_text(p_prizes) LOOP
  IF prize IS NULL OR prize IS DISTINCT FROM btrim(prize) OR char_length(prize) NOT BETWEEN 3 AND 100 OR prize~'[<>|[:cntrl:]]' THEN RAISE EXCEPTION 'Invalid prize' USING errcode='22023';END IF;
 END LOOP;
 SELECT 'FINAL: '||string_agg(value,' | ' ORDER BY ord) INTO line FROM jsonb_array_elements_text(p_prizes) WITH ORDINALITY x(value,ord);
 IF NOT (line=ANY(string_to_array(replace(btrim(p_terms),E'\r\n',E'\n'),E'\n'))) THEN RAISE EXCEPTION 'Final prizes must appear in approved rules' USING errcode='23514';END IF;
 SELECT * INTO c FROM public.campaigns WHERE id=p_campaign FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Campaign unavailable' USING errcode='42501';END IF;
 SELECT prizes INTO old_plan FROM public.gm_r36_final_plans WHERE campaign_id=p_campaign;
 IF FOUND THEN
  IF old_plan IS DISTINCT FROM p_prizes THEN RAISE EXCEPTION 'Final plan immutable' USING errcode='23514';END IF;
 ELSE
  IF c.status<>'DRAFT' OR EXISTS(SELECT 1 FROM public.campaign_runs WHERE campaign_id=p_campaign) THEN RAISE EXCEPTION 'Approval requires new draft' USING errcode='23514';END IF;
 END IF;
 approved:=public.gm_r27_approve_raffle(p_actor,p_campaign,p_prizes->>0,p_terms);
 IF old_plan IS NULL THEN
  INSERT INTO public.gm_r36_final_plans(campaign_id,prizes,approved_by) VALUES(p_campaign,p_prizes,p_actor);
  INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata) VALUES(c.organization_id,p_campaign,p_actor,'raffle.final.approved',p_campaign,jsonb_build_object('prizes',jsonb_array_length(p_prizes),'terms_sha256',approved->>'terms_sha256'));
 END IF;
 RETURN jsonb_build_object('campaign_id',p_campaign,'prizes',p_prizes,'terms_sha256',approved->>'terms_sha256','approved',true);
END $$;
-- No legacy single-prize draw can coexist with a multi-prize plan.
CREATE FUNCTION public.gm_r36_guard_legacy_draw() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 PERFORM 1 FROM public.campaigns WHERE id=NEW.campaign_id FOR UPDATE;
 IF EXISTS(SELECT 1 FROM public.gm_r36_final_plans WHERE campaign_id=NEW.campaign_id) THEN RAISE EXCEPTION 'Use approved final plan' USING errcode='23514';END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER gm_r36_legacy_draw_guard BEFORE INSERT ON public.gm_raffle_draws FOR EACH ROW EXECUTE FUNCTION public.gm_r36_guard_legacy_draw();
CREATE FUNCTION public.gm_r36_guard_final_run() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM public.gm_r36_final_plans WHERE campaign_id=OLD.campaign_id) AND (NEW.starts_at IS DISTINCT FROM OLD.starts_at OR NEW.ends_at IS DISTINCT FROM OLD.ends_at OR NEW.campaign_id IS DISTINCT FROM OLD.campaign_id OR (NEW.status='ACTIVE' AND OLD.status<>'ACTIVE')) THEN RAISE EXCEPTION 'Approved final plan fixes run window' USING errcode='23514';END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER gm_r36_final_run_guard BEFORE UPDATE ON public.campaign_runs FOR EACH ROW EXECUTE FUNCTION public.gm_r36_guard_final_run();
-- A second run would reset eligibility. Validate daily dates against the actual first run.
CREATE FUNCTION public.gm_r36_guard_run_insert() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
DECLARE v_zone text;
BEGIN
 SELECT timezone INTO v_zone FROM public.campaigns WHERE id=NEW.campaign_id FOR UPDATE;
 IF EXISTS(SELECT 1 FROM public.gm_r36_final_plans WHERE campaign_id=NEW.campaign_id) THEN
  IF EXISTS(SELECT 1 FROM public.campaign_runs WHERE campaign_id=NEW.campaign_id) THEN RAISE EXCEPTION 'Final plan permits one run only' USING errcode='23514';END IF;
  IF EXISTS(SELECT 1 FROM public.gm_r29_daily_plans d CROSS JOIN LATERAL jsonb_object_keys(d.schedule) AS k(day) WHERE d.campaign_id=NEW.campaign_id AND ((k.day::date::timestamp AT TIME ZONE v_zone) >= NEW.ends_at OR ((k.day::date+1)::timestamp AT TIME ZONE v_zone) <= NEW.starts_at)) THEN RAISE EXCEPTION 'Approved daily dates outside run' USING errcode='23514';END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER gm_r36_run_insert_guard BEFORE INSERT ON public.campaign_runs FOR EACH ROW EXECUTE FUNCTION public.gm_r36_guard_run_insert();
CREATE OR REPLACE FUNCTION public.gm_r29_guard_calendar() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF NEW.timezone IS DISTINCT FROM OLD.timezone AND (EXISTS(SELECT 1 FROM public.gm_r29_daily_plans WHERE campaign_id=OLD.id) OR EXISTS(SELECT 1 FROM public.gm_r36_final_plans WHERE campaign_id=OLD.id)) THEN RAISE EXCEPTION 'Approved raffle schedule fixes timezone' USING errcode='23514';END IF;
 RETURN NEW;
END $$;
-- Read/draw only within owner + campaign + run. Private receipts, no public winner publication.
CREATE FUNCTION public.gm_r36_final_status(p_actor uuid,p_campaign uuid,p_run uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE plan jsonb; h text; result public.gm_r36_final_results%ROWTYPE; r public.campaign_runs%ROWTYPE;
BEGIN
 IF NOT public.gm_s46_actor_allowed(p_actor) OR NOT public.gm_s42_owner(p_actor,p_campaign) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501';END IF;
 SELECT * INTO r FROM public.campaign_runs WHERE id=p_run AND campaign_id=p_campaign;
 IF NOT FOUND THEN RAISE EXCEPTION 'Run unavailable' USING errcode='42501';END IF;
 SELECT f.prizes,a.terms_sha256 INTO plan,h FROM public.gm_r36_final_plans f JOIN public.gm_r27_raffle_approvals a USING(campaign_id) WHERE f.campaign_id=p_campaign;
 SELECT * INTO result FROM public.gm_r36_final_results WHERE campaign_id=p_campaign AND run_id=p_run;
 RETURN jsonb_build_object('campaign_id',p_campaign,'run_id',p_run,'prizes',plan,'terms_sha256',h,'closed',r.status<>'CANCELLED' AND statement_timestamp()>=r.ends_at,'result',CASE WHEN result.run_id IS NULL THEN NULL ELSE jsonb_build_object('request_id',result.request_id,'awards',result.awards) END);
END $$;
CREATE FUNCTION public.gm_r36_final_draw(p_actor uuid,p_campaign uuid,p_run uuid,p_request uuid) RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE c public.campaigns%ROWTYPE;r public.campaign_runs%ROWTYPE; plan jsonb; h text; result public.gm_r36_final_results%ROWTYPE; awards jsonb; replay boolean:=false;
BEGIN
 IF p_actor IS NULL OR p_campaign IS NULL OR p_run IS NULL OR p_request IS NULL THEN RAISE EXCEPTION 'Invalid draw' USING errcode='22023';END IF;
 IF NOT public.gm_s46_actor_allowed(p_actor) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501';END IF;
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
  awards:=public.gm_raffle_pick_awards(p_campaign,p_run,NULL,plan);
  INSERT INTO public.gm_r36_final_results(campaign_id,run_id,request_id,requested_by,awards) VALUES(p_campaign,p_run,p_request,p_actor,awards);
  INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata) VALUES(c.organization_id,p_campaign,p_actor,'raffle.final.drawn',p_run,jsonb_build_object('request_id',p_request,'prizes',jsonb_array_length(awards),'terms_sha256',h));
 END IF;
 RETURN jsonb_build_object('campaign_id',p_campaign,'run_id',p_run,'request_id',p_request,'prizes',plan,'terms_sha256',h,'awards',awards,'already_drawn',replay);
END $$;

CREATE OR REPLACE FUNCTION public.gm_r29_daily_draw(p_actor uuid,p_campaign uuid,p_run uuid,p_day date,p_request uuid) RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE r public.campaign_runs%ROWTYPE; c public.campaigns%ROWTYPE; plan jsonb; prizes jsonb; result public.gm_r29_daily_results%ROWTYPE; awards jsonb; day_start timestamptz; day_end timestamptz;
BEGIN
 IF p_actor IS NULL OR p_campaign IS NULL OR p_run IS NULL OR p_day IS NULL OR p_request IS NULL THEN RAISE EXCEPTION 'Invalid draw' USING errcode='22023';END IF;
 -- Campaign then run: serialize against last claim and cancellation.
 SELECT ca.* INTO c FROM public.campaigns ca JOIN public.organizations o ON o.id=ca.organization_id WHERE ca.id=p_campaign AND o.owner_id=p_actor FOR UPDATE OF ca;
 IF NOT FOUND OR c.status NOT IN ('FREE_ACTIVE','LIVE','ENDED') THEN RAISE EXCEPTION 'Campaign unavailable' USING errcode='42501';END IF;
 SELECT * INTO r FROM public.campaign_runs WHERE id=p_run AND campaign_id=p_campaign FOR UPDATE;
 IF NOT FOUND OR r.status='CANCELLED' THEN RAISE EXCEPTION 'Run unavailable' USING errcode='42501';END IF;
 SELECT * INTO result FROM public.gm_r29_daily_results WHERE run_id=p_run AND campaign_day=p_day;
 IF FOUND THEN
  IF result.request_id IS DISTINCT FROM p_request THEN RAISE EXCEPTION 'Day already drawn' USING errcode='23505';END IF;
  RETURN jsonb_build_object('campaign_id',p_campaign,'run_id',p_run,'day',p_day,'request_id',p_request,'awards',result.awards,'already_drawn',true);
 END IF;
 IF EXISTS(SELECT 1 FROM public.gm_r29_daily_results WHERE run_id=p_run AND request_id=p_request) THEN RAISE EXCEPTION 'Request already used' USING errcode='23505';END IF;
 SELECT schedule INTO plan FROM public.gm_r29_daily_plans WHERE campaign_id=p_campaign;
 prizes:=plan->(p_day::text);
 IF prizes IS NULL OR public.gm_effective_campaign_modules(p_campaign)->>'random_raffle' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Day not approved' USING errcode='23514';END IF;
 day_start:=p_day::timestamp AT TIME ZONE c.timezone;
 day_end:=(p_day+1)::timestamp AT TIME ZONE c.timezone;
 IF day_start>=r.ends_at OR day_end<=r.starts_at OR clock_timestamp()<least(day_end,r.ends_at) THEN RAISE EXCEPTION 'Day not closed or outside run' USING errcode='23514';END IF;
 awards:=public.gm_raffle_pick_awards(p_campaign,p_run,p_day,prizes);
 INSERT INTO public.gm_r29_daily_results(campaign_id,run_id,campaign_day,request_id,requested_by,awards) VALUES(p_campaign,p_run,p_day,p_request,p_actor,awards);
 INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata) VALUES(c.organization_id,p_campaign,p_actor,'raffle.daily.drawn',p_run,jsonb_build_object('day',p_day,'request_id',p_request,'awards',jsonb_array_length(awards)));
 RETURN jsonb_build_object('campaign_id',p_campaign,'run_id',p_run,'day',p_day,'request_id',p_request,'awards',awards,'already_drawn',false);
END $$;

CREATE OR REPLACE FUNCTION public.gm_r29_guard_daily_claim() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
DECLARE c public.campaigns%ROWTYPE; r public.campaign_runs%ROWTYPE; t timestamptz;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.gm_r29_daily_plans WHERE campaign_id=NEW.campaign_id) AND NOT EXISTS(SELECT 1 FROM public.gm_r36_final_plans WHERE campaign_id=NEW.campaign_id) THEN RETURN NEW;END IF;
 SELECT * INTO c FROM public.campaigns WHERE id=NEW.campaign_id FOR SHARE;
 SELECT * INTO r FROM public.campaign_runs WHERE id=NEW.run_id AND campaign_id=c.id FOR SHARE;
 t:=clock_timestamp();
 IF r.id IS NULL OR c.status NOT IN ('FREE_ACTIVE','LIVE') OR r.status<>'ACTIVE' OR t<r.starts_at OR t>=r.ends_at OR NEW.campaign_day IS DISTINCT FROM (t AT TIME ZONE c.timezone)::date OR EXISTS(SELECT 1 FROM public.gm_r36_final_results WHERE campaign_id=c.id) OR EXISTS(SELECT 1 FROM public.gm_r29_daily_results WHERE campaign_id=c.id AND campaign_day=NEW.campaign_day) THEN RAISE EXCEPTION 'Daily eligibility closed' USING errcode='23514';END IF;
 RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.gm_raffle_admin_status(p_owner uuid,p_run uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_run public.campaign_runs%rowtype;v_flags jsonb;v_draw public.gm_raffle_draws%rowtype;
 v_tickets integer;v_winner text;
BEGIN
 SELECT r.* INTO v_run FROM public.campaign_runs r
 JOIN public.campaigns c ON c.id=r.campaign_id
 JOIN public.organizations o ON o.id=c.organization_id
 WHERE r.id=p_run AND o.owner_id=p_owner;
 IF NOT FOUND THEN RAISE EXCEPTION 'Run not found or unauthorized' USING errcode='42501';END IF;
 v_flags:=public.gm_effective_campaign_modules(v_run.campaign_id);
 SELECT count(*) INTO v_tickets FROM public.gm_daily_surprise_claims WHERE run_id=p_run;
 SELECT * INTO v_draw FROM public.gm_raffle_draws WHERE run_id=p_run;
 IF FOUND THEN
  SELECT p.alias INTO v_winner FROM public.gm_daily_surprise_claims dc
   JOIN public.participant_profiles p ON p.id=dc.profile_id
   WHERE dc.id=v_draw.winning_claim_id;
 END IF;
 RETURN jsonb_build_object('run_id',p_run,'campaign_id',v_run.campaign_id,
  'eligible_tickets',v_tickets,'closed',clock_timestamp()>=v_run.ends_at,
  'enabled',coalesce((v_flags->>'random_raffle')::boolean,false) AND NOT EXISTS(SELECT 1 FROM public.gm_r36_final_plans WHERE campaign_id=v_run.campaign_id),
  'draw',CASE WHEN v_draw.id IS NOT NULL THEN jsonb_build_object(
     'id',v_draw.id,'prize_name',v_draw.prize_name,'winning_claim_id',v_draw.winning_claim_id,
     'winner_alias',v_winner,'terms_sha256',v_draw.terms_sha256,
     'eligible_tickets',v_draw.eligible_tickets,'entropy_hex',v_draw.entropy_hex,
     'selected_index',v_draw.selected_index,'algorithm',v_draw.algorithm,
     'drawn_at',v_draw.drawn_at) ELSE NULL END);
END $$;


REVOKE ALL ON FUNCTION public.gm_raffle_pick_awards(uuid,uuid,date,jsonb),public.gm_r36_approve_final(uuid,uuid,jsonb,text),public.gm_r36_final_status(uuid,uuid,uuid),public.gm_r36_final_draw(uuid,uuid,uuid,uuid),public.gm_r36_guard_legacy_draw(),public.gm_r36_guard_final_run(),public.gm_r36_guard_run_insert() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.gm_raffle_pick_awards(uuid,uuid,date,jsonb),public.gm_r36_approve_final(uuid,uuid,jsonb,text),public.gm_r36_final_status(uuid,uuid,uuid),public.gm_r36_final_draw(uuid,uuid,uuid,uuid) TO service_role;
COMMIT;
