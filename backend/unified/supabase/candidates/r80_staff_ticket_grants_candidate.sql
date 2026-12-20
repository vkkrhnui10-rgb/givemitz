-- R80 CANDIDATE. Who may give raffle tickets (R78 follow-up).
--  * Fix: gm_r78_grant accepted ANY active staff (guides and read-only viewers too). Now: the owner or a co-manager only.
--  * New: the owner (or a co-manager) can let guides and teachers give tickets to students of their own group:
--    1..5 tickets per grant, at most 5 a day to one student from one giver, at most 30 a day per giver (campaign day,
--    campaign time zone), and the R78 cap of 1000 manual tickets per person per run still holds. Off by default.
--    A teacher whose bonus permission is off cannot give tickets either.
--  * New: the guide/teacher view: their group's participants in the run, their manual tickets, and what is left today.
-- Same append-only ledger (gm_r78_ticket_grants, granted_by = the giver), same final pool. Service role only.
BEGIN;
DO $guard$ BEGIN
 IF to_regclass('public.gm_r78_ticket_grants') IS NULL OR to_regprocedure('public.gm_r78_grant(uuid,uuid,uuid,uuid,integer,text,uuid)') IS NULL
  OR to_regclass('public.gm_campaign_staff') IS NULL OR to_regclass('public.gm_r63_teachers') IS NULL OR to_regclass('public.audit_events') IS NULL THEN
  RAISE EXCEPTION 'R80_VERSION_DRIFT: R78/S43/R63 missing' USING errcode='55000'; END IF;
 IF to_regprocedure('public.gm_r80_staff_grant(uuid,uuid,uuid,uuid,integer,text,uuid)') IS NOT NULL THEN
  RAISE EXCEPTION 'R80_VERSION_DRIFT: already applied' USING errcode='55000'; END IF;
END $guard$;

CREATE INDEX gm_r80_grants_giver ON public.gm_r78_ticket_grants(run_id,granted_by,created_at);

CREATE TABLE public.gm_r80_staff_tickets(
 campaign_id uuid PRIMARY KEY REFERENCES public.campaigns(id) ON DELETE CASCADE,
 enabled boolean NOT NULL,
 updated_by uuid NOT NULL,
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE public.gm_r80_staff_tickets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gm_r80_staff_tickets FROM PUBLIC,anon,authenticated;

-- the owner, or an active co-manager (staff role 'manager')
CREATE FUNCTION public.gm_r80_full_manager(p_user uuid,p_campaign uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path='' AS $f$
 SELECT p_user IS NOT NULL AND p_campaign IS NOT NULL AND (
  EXISTS(SELECT 1 FROM public.campaigns ca JOIN public.organizations o ON o.id=ca.organization_id WHERE ca.id=p_campaign AND o.owner_id=p_user)
  OR EXISTS(SELECT 1 FROM public.gm_campaign_staff s WHERE s.campaign_id=p_campaign AND s.user_id=p_user AND s.active AND s.role='manager'));
$f$;

-- the group a guide/teacher may give tickets to (NULL: not allowed). A teacher row with can_bonus off blocks it.
CREATE FUNCTION public.gm_r80_staff_group(p_user uuid,p_campaign uuid) RETURNS uuid
LANGUAGE sql STABLE SET search_path='' AS $f$
 SELECT s.group_id FROM public.gm_campaign_staff s
 WHERE s.campaign_id=p_campaign AND s.user_id=p_user AND s.active AND s.role='guide' AND s.group_id IS NOT NULL
  AND NOT EXISTS(SELECT 1 FROM public.gm_r63_teachers t WHERE t.campaign_id=p_campaign AND t.user_id=p_user AND NOT t.can_bonus);
$f$;

CREATE OR REPLACE FUNCTION public.gm_r78_grant(p_actor uuid,p_campaign uuid,p_run uuid,p_profile uuid,p_tickets integer,p_reason text,p_request uuid) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $f$
DECLARE v_org uuid; v_row public.gm_r78_ticket_grants%ROWTYPE; v_total integer; v_reason text; v_replay boolean:=false;
BEGIN
 IF p_actor IS NULL OR p_campaign IS NULL OR p_run IS NULL OR p_profile IS NULL OR p_request IS NULL THEN RAISE EXCEPTION 'Invalid request' USING errcode='22023'; END IF;
 -- R80: only the owner or a co-manager gives tickets freely (guides and viewers no longer can; guides use gm_r80_staff_grant)
 IF NOT public.gm_r80_full_manager(p_actor,p_campaign) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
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

CREATE FUNCTION public.gm_r80_set_staff_tickets(p_actor uuid,p_campaign uuid,p_enabled boolean) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $f$
DECLARE v_org uuid;
BEGIN
 IF p_actor IS NULL OR p_campaign IS NULL OR p_enabled IS NULL THEN RAISE EXCEPTION 'Invalid request' USING errcode='22023'; END IF;
 IF NOT public.gm_r80_full_manager(p_actor,p_campaign) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 SELECT organization_id INTO v_org FROM public.campaigns WHERE id=p_campaign;
 INSERT INTO public.gm_r80_staff_tickets(campaign_id,enabled,updated_by) VALUES(p_campaign,p_enabled,p_actor)
  ON CONFLICT(campaign_id) DO UPDATE SET enabled=EXCLUDED.enabled,updated_by=EXCLUDED.updated_by,updated_at=clock_timestamp();
 INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata)
  VALUES(v_org,p_campaign,p_actor,'raffle.staff_tickets.set',p_campaign,jsonb_build_object('enabled',p_enabled));
 RETURN jsonb_build_object('enabled',p_enabled);
END $f$;

CREATE FUNCTION public.gm_r80_staff_grant(p_actor uuid,p_campaign uuid,p_run uuid,p_profile uuid,p_tickets integer,p_reason text,p_request uuid) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $f$
DECLARE v_org uuid; v_tz text; v_group uuid; v_from timestamptz; v_row public.gm_r78_ticket_grants%ROWTYPE; v_total integer; v_mine integer; v_one integer; v_reason text; v_replay boolean:=false;
BEGIN
 IF p_actor IS NULL OR p_campaign IS NULL OR p_run IS NULL OR p_profile IS NULL OR p_request IS NULL THEN RAISE EXCEPTION 'Invalid request' USING errcode='22023'; END IF;
 v_group:=public.gm_r80_staff_group(p_actor,p_campaign);
 IF v_group IS NULL THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 IF p_tickets IS NULL OR p_tickets<1 OR p_tickets>5 THEN RAISE EXCEPTION 'Invalid ticket count' USING errcode='22023'; END IF;
 v_reason:=btrim(coalesce(p_reason,''));
 IF char_length(v_reason) NOT BETWEEN 1 AND 120 THEN RAISE EXCEPTION 'Reason required' USING errcode='22023'; END IF;
 IF NOT coalesce((SELECT enabled FROM public.gm_r80_staff_tickets WHERE campaign_id=p_campaign),false) THEN RAISE EXCEPTION 'Staff tickets off' USING errcode='P2603'; END IF;
 SELECT ca.organization_id,ca.timezone INTO v_org,v_tz FROM public.campaign_runs r JOIN public.campaigns ca ON ca.id=r.campaign_id
  WHERE r.id=p_run AND r.campaign_id=p_campaign AND r.status NOT IN ('CANCELLED','ENDED') FOR SHARE OF r;
 IF NOT FOUND THEN RAISE EXCEPTION 'Run not open' USING errcode='55000'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.participations pa JOIN public.participant_profiles pp ON pp.id=pa.profile_id AND pp.archived_at IS NULL
   WHERE pa.run_id=p_run AND pa.profile_id=p_profile AND pp.campaign_id=p_campaign AND pp.group_id=v_group) THEN RAISE EXCEPTION 'Not in your group' USING errcode='42501'; END IF;
 -- one giver at a time (daily caps), then one person at a time (the 1000 cap shared with managers): always in this order
 PERFORM pg_advisory_xact_lock(hashtextextended(p_run::text||p_actor::text,80));
 PERFORM pg_advisory_xact_lock(hashtextextended(p_run::text||p_profile::text,78));
 SELECT * INTO v_row FROM public.gm_r78_ticket_grants WHERE campaign_id=p_campaign AND request_id=p_request;
 IF FOUND THEN
  IF v_row.run_id<>p_run OR v_row.profile_id<>p_profile OR v_row.tickets<>p_tickets OR v_row.reason<>v_reason OR v_row.granted_by<>p_actor THEN
   RAISE EXCEPTION 'Request id reused' USING errcode='23505'; END IF;
  v_replay:=true;
 ELSE
  v_from:=date_trunc('day',clock_timestamp() AT TIME ZONE v_tz) AT TIME ZONE v_tz;
  SELECT coalesce(sum(tickets),0) INTO v_mine FROM public.gm_r78_ticket_grants WHERE run_id=p_run AND granted_by=p_actor AND created_at>=v_from;
  IF v_mine+p_tickets>30 THEN RAISE EXCEPTION 'Daily giving limit reached' USING errcode='P2604'; END IF;
  SELECT coalesce(sum(tickets),0) INTO v_one FROM public.gm_r78_ticket_grants WHERE run_id=p_run AND granted_by=p_actor AND profile_id=p_profile AND created_at>=v_from;
  IF v_one+p_tickets>5 THEN RAISE EXCEPTION 'Daily limit for this student reached' USING errcode='P2605'; END IF;
  SELECT coalesce(sum(tickets),0) INTO v_total FROM public.gm_r78_ticket_grants WHERE run_id=p_run AND profile_id=p_profile;
  IF v_total+p_tickets>1000 THEN RAISE EXCEPTION 'Manual ticket limit reached' USING errcode='P2602'; END IF;
  INSERT INTO public.gm_r78_ticket_grants(campaign_id,run_id,profile_id,request_id,tickets,reason,granted_by)
   VALUES(p_campaign,p_run,p_profile,p_request,p_tickets,v_reason,p_actor) RETURNING * INTO v_row;
  INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata)
   VALUES(v_org,p_campaign,p_actor,'raffle.tickets.staff_granted',p_profile,jsonb_build_object('request_id',p_request,'tickets',p_tickets,'run_id',p_run,'group_id',v_group));
 END IF;
 v_from:=date_trunc('day',clock_timestamp() AT TIME ZONE v_tz) AT TIME ZONE v_tz;
 SELECT coalesce(sum(tickets),0) INTO v_mine FROM public.gm_r78_ticket_grants WHERE run_id=p_run AND granted_by=p_actor AND created_at>=v_from;
 SELECT coalesce(sum(tickets),0) INTO v_total FROM public.gm_r78_ticket_grants WHERE run_id=p_run AND profile_id=p_profile;
 RETURN jsonb_build_object('grant_id',v_row.id,'tickets',v_row.tickets,'manual_total',v_total,'given_today',v_mine,'left_today',greatest(0,30-v_mine),'already_granted',v_replay);
END $f$;

-- guide/teacher view: whether giving is on, what is left today, and their group's participants in this run (at most 500)
CREATE FUNCTION public.gm_r80_staff_ticket_view(p_actor uuid,p_campaign uuid,p_run uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $f$
DECLARE v_group uuid; v_tz text; v_from timestamptz; v_mine integer; rows_ jsonb;
BEGIN
 IF p_actor IS NULL OR p_campaign IS NULL OR p_run IS NULL THEN RAISE EXCEPTION 'Invalid request' USING errcode='22023'; END IF;
 v_group:=public.gm_r80_staff_group(p_actor,p_campaign);
 IF v_group IS NULL THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 SELECT ca.timezone INTO v_tz FROM public.campaign_runs r JOIN public.campaigns ca ON ca.id=r.campaign_id WHERE r.id=p_run AND r.campaign_id=p_campaign;
 IF NOT FOUND THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 v_from:=date_trunc('day',clock_timestamp() AT TIME ZONE v_tz) AT TIME ZONE v_tz;
 SELECT coalesce(sum(tickets),0) INTO v_mine FROM public.gm_r78_ticket_grants WHERE run_id=p_run AND granted_by=p_actor AND created_at>=v_from;
 SELECT coalesce(jsonb_agg(jsonb_build_object('profile_id',q.id,'name',q.alias,'manual',q.manual,'mine_today',q.mine) ORDER BY q.alias,q.id),'[]') INTO rows_ FROM (
  SELECT pp.id,pp.alias,
   (SELECT coalesce(sum(g.tickets),0) FROM public.gm_r78_ticket_grants g WHERE g.run_id=p_run AND g.profile_id=pp.id)::int manual,
   (SELECT coalesce(sum(g.tickets),0) FROM public.gm_r78_ticket_grants g WHERE g.run_id=p_run AND g.profile_id=pp.id AND g.granted_by=p_actor AND g.created_at>=v_from)::int mine
  FROM public.participations pa JOIN public.participant_profiles pp ON pp.id=pa.profile_id AND pp.archived_at IS NULL
  WHERE pa.run_id=p_run AND pp.campaign_id=p_campaign AND pp.group_id=v_group
  ORDER BY pp.alias,pp.id LIMIT 500) q;
 RETURN jsonb_build_object('enabled',coalesce((SELECT enabled FROM public.gm_r80_staff_tickets WHERE campaign_id=p_campaign),false),
  'group_id',v_group,'given_today',v_mine,'left_today',greatest(0,30-v_mine),'per_student_day',5,'per_grant',5,'rows',rows_);
END $f$;

-- owner/co-manager: is staff giving on (for the settings switch)
CREATE FUNCTION public.gm_r80_staff_tickets_state(p_actor uuid,p_campaign uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $f$
BEGIN
 IF NOT public.gm_r80_full_manager(p_actor,p_campaign) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 RETURN jsonb_build_object('enabled',coalesce((SELECT enabled FROM public.gm_r80_staff_tickets WHERE campaign_id=p_campaign),false));
END $f$;

REVOKE ALL ON FUNCTION public.gm_r80_full_manager(uuid,uuid),public.gm_r80_staff_group(uuid,uuid),public.gm_r80_set_staff_tickets(uuid,uuid,boolean),
 public.gm_r80_staff_grant(uuid,uuid,uuid,uuid,integer,text,uuid),public.gm_r80_staff_ticket_view(uuid,uuid,uuid),public.gm_r80_staff_tickets_state(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r80_full_manager(uuid,uuid),public.gm_r80_staff_group(uuid,uuid),public.gm_r80_set_staff_tickets(uuid,uuid,boolean),
 public.gm_r80_staff_grant(uuid,uuid,uuid,uuid,integer,text,uuid),public.gm_r80_staff_ticket_view(uuid,uuid,uuid),public.gm_r80_staff_tickets_state(uuid,uuid) TO service_role;
COMMIT;
