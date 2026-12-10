-- R29 candidate only; after R27. Never apply to hosted DB before PG17 acceptance.
BEGIN;
CREATE TABLE public.gm_r29_daily_plans (
 campaign_id uuid PRIMARY KEY REFERENCES public.gm_r27_raffle_approvals(campaign_id) ON DELETE RESTRICT,
 schedule jsonb NOT NULL CHECK(jsonb_typeof(schedule)='object' AND octet_length(schedule::text)<=8000),
 approved_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
 approved_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE public.gm_r29_daily_results (
 campaign_id uuid NOT NULL REFERENCES public.gm_r29_daily_plans(campaign_id) ON DELETE RESTRICT,
 run_id uuid NOT NULL,
 campaign_day date NOT NULL,
 request_id uuid NOT NULL,
 requested_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
 awards jsonb NOT NULL CHECK(jsonb_typeof(awards)='array' AND jsonb_array_length(awards) BETWEEN 1 AND 5),
 drawn_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(run_id,campaign_day), UNIQUE(campaign_id,campaign_day), UNIQUE(run_id,request_id),
 FOREIGN KEY(run_id,campaign_id) REFERENCES public.campaign_runs(id,campaign_id) ON DELETE RESTRICT
);
ALTER TABLE public.gm_r29_daily_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gm_r29_daily_results ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gm_r29_daily_plans,public.gm_r29_daily_results FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT ON public.gm_r29_daily_plans,public.gm_r29_daily_results TO service_role;
CREATE TRIGGER gm_r29_plans_immutable BEFORE UPDATE OR DELETE ON public.gm_r29_daily_plans FOR EACH ROW EXECUTE FUNCTION public.reject_ledger_mutation();
CREATE TRIGGER gm_r29_results_immutable BEFORE UPDATE OR DELETE ON public.gm_r29_daily_results FOR EACH ROW EXECUTE FUNCTION public.reject_ledger_mutation();
CREATE INDEX gm_r29_claim_day ON public.gm_daily_surprise_claims(run_id,campaign_day,profile_id,id);

-- Operator approval only before first run, with exact prize schedule already in public rules.
-- Format per line: YYYY-MM-DD: prize 1 | prize 2. Participation must be free.
CREATE FUNCTION public.gm_r29_approve_daily(p_actor uuid,p_campaign uuid,p_schedule jsonb) RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE c public.campaigns%ROWTYPE; a public.gm_r27_raffle_approvals%ROWTYPE; old_plan jsonb; rules text; d text; prizes jsonb; prize text; line text; n int;
BEGIN
 PERFORM public.gm_s46_operator(p_actor);
 IF p_schedule IS NULL OR jsonb_typeof(p_schedule)<>'object' OR octet_length(p_schedule::text)>8000 THEN RAISE EXCEPTION 'Invalid schedule' USING errcode='22023';END IF;
 SELECT count(*) INTO n FROM jsonb_object_keys(p_schedule);
 IF n NOT BETWEEN 1 AND 31 THEN RAISE EXCEPTION 'Invalid schedule size' USING errcode='22023';END IF;
 SELECT * INTO c FROM public.campaigns WHERE id=p_campaign FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Campaign unavailable' USING errcode='42501';END IF;
 SELECT * INTO a FROM public.gm_r27_raffle_approvals WHERE campaign_id=p_campaign;
 IF NOT FOUND THEN RAISE EXCEPTION 'R27 approval required' USING errcode='23514';END IF;
 SELECT rules_text INTO rules FROM public.gm_campaign_story WHERE campaign_id=p_campaign FOR SHARE;
 IF rules IS NULL OR encode(extensions.digest(convert_to(rules,'UTF8'),'sha256'),'hex') IS DISTINCT FROM a.terms_sha256 THEN RAISE EXCEPTION 'Rules mismatch' USING errcode='23514';END IF;
 FOR d,prizes IN SELECT key,value FROM jsonb_each(p_schedule) LOOP
  IF d !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' OR d::date::text IS DISTINCT FROM d OR jsonb_typeof(prizes)<>'array' THEN RAISE EXCEPTION 'Invalid day' USING errcode='22023';END IF;
  IF jsonb_array_length(prizes) NOT BETWEEN 1 AND 5 THEN RAISE EXCEPTION 'Invalid prizes' USING errcode='22023';END IF;
  line:=d||': ';
  FOR prize IN SELECT value#>>'{}' FROM jsonb_array_elements(prizes) WITH ORDINALITY AS x(value,ord) ORDER BY ord LOOP
   IF prize IS NULL OR prize IS DISTINCT FROM btrim(prize) OR char_length(prize) NOT BETWEEN 3 AND 100 OR prize~'[<>|[:cntrl:]]' THEN RAISE EXCEPTION 'Invalid prize' USING errcode='22023';END IF;
  END LOOP;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(prizes) x WHERE jsonb_typeof(x)<>'string') THEN RAISE EXCEPTION 'Invalid prize type' USING errcode='22023';END IF;
  SELECT line||string_agg(value,' | ' ORDER BY ord) INTO line FROM jsonb_array_elements_text(prizes) WITH ORDINALITY x(value,ord);
  IF NOT (line=ANY(string_to_array(replace(rules,E'\r\n',E'\n'),E'\n'))) THEN RAISE EXCEPTION 'Schedule must appear in approved public rules' USING errcode='23514';END IF;
 END LOOP;
 SELECT schedule INTO old_plan FROM public.gm_r29_daily_plans WHERE campaign_id=p_campaign;
 IF FOUND THEN
  IF old_plan IS DISTINCT FROM p_schedule THEN RAISE EXCEPTION 'Schedule is immutable' USING errcode='23514';END IF;
 ELSE
  IF c.status<>'DRAFT' OR EXISTS(SELECT 1 FROM public.campaign_runs WHERE campaign_id=p_campaign) THEN RAISE EXCEPTION 'Approval requires new draft' USING errcode='23514';END IF;
  INSERT INTO public.gm_r29_daily_plans(campaign_id,schedule,approved_by) VALUES(p_campaign,p_schedule,p_actor);
  INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata) VALUES(c.organization_id,p_campaign,p_actor,'raffle.daily.approved',p_campaign,jsonb_build_object('days',n,'terms_sha256',a.terms_sha256));
 END IF;
 RETURN jsonb_build_object('campaign_id',p_campaign,'schedule',p_schedule,'approved',true);
END $$;

-- Calendar boundaries cannot move once the daily schedule is approved; cancellation remains available.
CREATE FUNCTION public.gm_r29_guard_calendar() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF NEW.timezone IS DISTINCT FROM OLD.timezone AND EXISTS(SELECT 1 FROM public.gm_r29_daily_plans WHERE campaign_id=OLD.id) THEN RAISE EXCEPTION 'Approved daily schedule fixes timezone' USING errcode='23514';END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER gm_r29_calendar_guard BEFORE UPDATE ON public.campaigns FOR EACH ROW EXECUTE FUNCTION public.gm_r29_guard_calendar();
CREATE FUNCTION public.gm_r29_guard_run() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM public.gm_r29_daily_plans WHERE campaign_id=OLD.campaign_id) AND (NEW.starts_at IS DISTINCT FROM OLD.starts_at OR NEW.ends_at IS DISTINCT FROM OLD.ends_at OR NEW.campaign_id IS DISTINCT FROM OLD.campaign_id OR (NEW.status='ACTIVE' AND OLD.status<>'ACTIVE')) THEN RAISE EXCEPTION 'Approved daily schedule fixes run window' USING errcode='23514';END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER gm_r29_run_guard BEFORE UPDATE ON public.campaign_runs FOR EACH ROW EXECUTE FUNCTION public.gm_r29_guard_run();

-- Recheck at insert, after the existing claim RPC acquired campaign/run SHARE locks.
-- Reject a delayed claim crossing midnight or the run end, not a new ticket on the old day.
CREATE FUNCTION public.gm_r29_guard_daily_claim() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
DECLARE c public.campaigns%ROWTYPE; r public.campaign_runs%ROWTYPE; t timestamptz;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.gm_r29_daily_plans WHERE campaign_id=NEW.campaign_id) THEN RETURN NEW;END IF;
 SELECT * INTO c FROM public.campaigns WHERE id=NEW.campaign_id FOR SHARE;
 SELECT * INTO r FROM public.campaign_runs WHERE id=NEW.run_id AND campaign_id=c.id FOR SHARE;
 t:=clock_timestamp();
 IF r.id IS NULL OR c.status NOT IN ('FREE_ACTIVE','LIVE') OR r.status<>'ACTIVE' OR t<r.starts_at OR t>=r.ends_at OR NEW.campaign_day IS DISTINCT FROM (t AT TIME ZONE c.timezone)::date OR EXISTS(SELECT 1 FROM public.gm_r29_daily_results WHERE campaign_id=c.id AND campaign_day=NEW.campaign_day) THEN RAISE EXCEPTION 'Daily eligibility closed' USING errcode='23514';END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER gm_r29_daily_claim_guard BEFORE INSERT ON public.gm_daily_surprise_claims FOR EACH ROW EXECUTE FUNCTION public.gm_r29_guard_daily_claim();

-- Owner-only; one transaction per day, all prizes recorded together; no repeated draw.
-- Same profile can win on other days or in separate final draw, never twice in this daily draw.
CREATE FUNCTION public.gm_r29_daily_draw(p_actor uuid,p_campaign uuid,p_run uuid,p_day date,p_request uuid) RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE r public.campaign_runs%ROWTYPE; c public.campaigns%ROWTYPE; plan jsonb; prizes jsonb; result public.gm_r29_daily_results%ROWTYPE; prize text; winners uuid[]:='{}'; awards jsonb:='[]'; n int; idx int; entropy bytea; ticket uuid; profile uuid; alias_text text; day_start timestamptz; day_end timestamptz;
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
 FOR prize IN SELECT value FROM jsonb_array_elements_text(prizes) WITH ORDINALITY x(value,ord) ORDER BY ord LOOP
  SELECT pick.ticket_id,pick.winner_profile,pick.eligible_tickets,pick.selected_index,pick.entropy INTO ticket,profile,n,idx,entropy
  FROM public.gm_raffle_pick_ticket(p_campaign,p_run,p_day,winners) pick;
  IF NOT FOUND THEN awards:=awards||jsonb_build_array(jsonb_build_object('prize',prize,'state','UNAWARDED'));CONTINUE;END IF;
  SELECT pp.alias INTO alias_text FROM public.participant_profiles pp WHERE pp.id=profile AND pp.campaign_id=p_campaign;
  winners:=array_append(winners,profile);
  awards:=awards||jsonb_build_array(jsonb_build_object('prize',prize,'state','AWARDED','winning_claim_id',ticket,'winner_alias',alias_text,'eligible_tickets',n,'selected_index',idx,'entropy_hex',encode(entropy,'hex')));
 END LOOP;
 INSERT INTO public.gm_r29_daily_results(campaign_id,run_id,campaign_day,request_id,requested_by,awards) VALUES(p_campaign,p_run,p_day,p_request,p_actor,awards);
 INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata) VALUES(c.organization_id,p_campaign,p_actor,'raffle.daily.drawn',p_run,jsonb_build_object('day',p_day,'request_id',p_request,'awards',jsonb_array_length(awards)));
 RETURN jsonb_build_object('campaign_id',p_campaign,'run_id',p_run,'day',p_day,'request_id',p_request,'awards',awards,'already_drawn',false);
END $$;
CREATE FUNCTION public.gm_r29_daily_status(p_actor uuid,p_campaign uuid,p_run uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE plan jsonb; results jsonb;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.campaign_runs r JOIN public.campaigns c ON c.id=r.campaign_id JOIN public.organizations o ON o.id=c.organization_id WHERE r.id=p_run AND c.id=p_campaign AND o.owner_id=p_actor) THEN RAISE EXCEPTION 'Run unavailable' USING errcode='42501';END IF;
 SELECT schedule INTO plan FROM public.gm_r29_daily_plans WHERE campaign_id=p_campaign;
 SELECT coalesce(jsonb_agg(jsonb_build_object('day',campaign_day,'request_id',request_id,'awards',awards) ORDER BY campaign_day),'[]') INTO results FROM public.gm_r29_daily_results WHERE run_id=p_run AND campaign_id=p_campaign;
 RETURN jsonb_build_object('campaign_id',p_campaign,'run_id',p_run,'schedule',plan,'results',results);
END $$;
REVOKE ALL ON FUNCTION public.gm_r29_approve_daily(uuid,uuid,jsonb),public.gm_r29_daily_draw(uuid,uuid,uuid,date,uuid),public.gm_r29_daily_status(uuid,uuid,uuid),public.gm_r29_guard_calendar(),public.gm_r29_guard_run(),public.gm_r29_guard_daily_claim() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r29_approve_daily(uuid,uuid,jsonb),public.gm_r29_daily_draw(uuid,uuid,uuid,date,uuid),public.gm_r29_daily_status(uuid,uuid,uuid) TO service_role;
COMMIT;
