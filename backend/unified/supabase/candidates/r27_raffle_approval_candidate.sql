-- R27 CANDIDATE ONLY. Do not apply to hosted databases. No migration ledger entry.
-- Apply only on disposable PG17 after 46 immutable baseline migrations.
-- Preserve S41 hard lock on owner overrides; an approved DRAFT is the only exception
-- in the server-computed effective flags. All draws remain one per run.
BEGIN;
CREATE TABLE public.gm_r27_raffle_approvals(
 campaign_id uuid PRIMARY KEY REFERENCES public.campaigns(id) ON DELETE RESTRICT,
 prize_name text NOT NULL CHECK(char_length(prize_name) BETWEEN 3 AND 100),
 terms_sha256 text NOT NULL CHECK(terms_sha256 ~ '^[a-f0-9]{64}$'),
 approved_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
 approved_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE public.gm_r27_raffle_approvals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gm_r27_raffle_approvals FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT ON public.gm_r27_raffle_approvals TO service_role;
CREATE TRIGGER gm_r27_raffle_approval_immutable BEFORE UPDATE OR DELETE ON public.gm_r27_raffle_approvals
 FOR EACH ROW EXECUTE FUNCTION public.reject_ledger_mutation();
-- Rules must remain exactly as approved; other story fields may still be edited.
CREATE FUNCTION public.gm_r27_freeze_raffle_rules() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM public.gm_r27_raffle_approvals WHERE campaign_id=OLD.campaign_id) THEN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Approved raffle rules cannot be removed' USING errcode='23514';END IF;
  IF NEW.campaign_id IS DISTINCT FROM OLD.campaign_id OR NEW.rules_text IS DISTINCT FROM OLD.rules_text THEN RAISE EXCEPTION 'Approved raffle rules cannot change' USING errcode='23514';END IF;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD;END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.gm_r27_freeze_raffle_rules() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER gm_r27_raffle_rules_frozen BEFORE UPDATE OR DELETE ON public.gm_campaign_story FOR EACH ROW EXECUTE FUNCTION public.gm_r27_freeze_raffle_rules();
CREATE FUNCTION public.gm_r27_approve_raffle(p_actor uuid,p_campaign uuid,p_prize text,p_terms text) RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE c public.campaigns%ROWTYPE; a public.gm_r27_raffle_approvals%ROWTYPE; rules text; h text;
BEGIN
 PERFORM public.gm_s46_operator(p_actor);
 p_prize:=btrim(p_prize);p_terms:=btrim(p_terms);
 IF p_prize IS NULL OR char_length(p_prize) NOT BETWEEN 3 AND 100 OR p_prize~'[<>[:cntrl:]]' OR p_terms IS NULL OR char_length(p_terms) NOT BETWEEN 40 AND 1800 OR octet_length(p_terms)>4000 THEN RAISE EXCEPTION 'Invalid prize or terms' USING errcode='22023';END IF;
 SELECT * INTO c FROM public.campaigns WHERE id=p_campaign FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Campaign unavailable' USING errcode='42501';END IF;
 SELECT rules_text INTO rules FROM public.gm_campaign_story WHERE campaign_id=p_campaign FOR SHARE;
 IF rules IS DISTINCT FROM p_terms THEN RAISE EXCEPTION 'Rules must match the saved public campaign rules' USING errcode='23514';END IF;
 h:=encode(extensions.digest(convert_to(p_terms,'UTF8'),'sha256'),'hex');
 SELECT * INTO a FROM public.gm_r27_raffle_approvals WHERE campaign_id=p_campaign;
 IF FOUND THEN
  IF a.prize_name IS DISTINCT FROM p_prize OR a.terms_sha256 IS DISTINCT FROM h THEN RAISE EXCEPTION 'Approval conflict' USING errcode='23514';END IF;
 ELSE
  IF c.status<>'DRAFT' OR EXISTS(SELECT 1 FROM public.campaign_runs WHERE campaign_id=p_campaign) OR public.gm_effective_campaign_modules(p_campaign)->>'private_progress' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Approval requires a new draft with private progress enabled' USING errcode='23514';END IF;
  INSERT INTO public.gm_r27_raffle_approvals(campaign_id,prize_name,terms_sha256,approved_by) VALUES(p_campaign,p_prize,h,p_actor) RETURNING * INTO a;
  INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata) VALUES(c.organization_id,p_campaign,p_actor,'raffle.rules.approved',p_campaign,jsonb_build_object('terms_sha256',h));
 END IF;
 RETURN jsonb_build_object('campaign_id',a.campaign_id,'prize_name',a.prize_name,'terms_sha256',a.terms_sha256,'approved',true);
END $$;
REVOKE ALL ON FUNCTION public.gm_r27_approve_raffle(uuid,uuid,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r27_approve_raffle(uuid,uuid,text,text) TO service_role;
create or replace function public.gm_effective_campaign_modules(p_campaign uuid)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare v_defaults jsonb;v_overrides jsonb;v_effective jsonb;
begin
 v_defaults:=public.gm_default_campaign_modules(p_campaign);
 if v_defaults is null then return null;end if;
 select coalesce(m.overrides,'{}'::jsonb) into v_overrides
 from public.gm_campaign_modules m where m.campaign_id=p_campaign;
 v_effective:=v_defaults||coalesce(v_overrides,'{}'::jsonb);
 -- Campaign structure can change after a setting was saved. Never publish an
 -- impossible group scoreboard or goal after groups/goal have been removed.
 if (v_defaults->>'group_leaderboard')::boolean=false then
  v_effective:=jsonb_set(v_effective,'{group_leaderboard}','false'::jsonb);
 end if;
 if (v_defaults->>'goal_progress')::boolean=false then
  v_effective:=jsonb_set(v_effective,'{goal_progress}','false'::jsonb);
 end if;
 -- A disabled personal progress card cannot leak achievement details.
 if (v_effective->>'private_progress')::boolean=false then
  v_effective:=v_effective||'{"personal_levels":false,"streaks":false,"individual_leaderboard":false,"raffle_tickets":false}'::jsonb;
 end if;
 if (v_defaults->>'streaks')::boolean=false then
  v_effective:=jsonb_set(v_effective,'{streaks}','false'::jsonb);
 end if;
 -- An unsupported group structure or owner-disabled group board must NEVER
 -- permit a rank alert to be public. This rule also handles previously saved
 -- overrides if the campaign group list later changes.
 if (v_effective->>'group_leaderboard')::boolean is distinct from true then
  v_effective:=jsonb_set(v_effective,'{leader_change_alert}','false'::jsonb);
  v_effective:=jsonb_set(v_effective,'{team_challenges}','false'::jsonb);
 end if;
 if exists(select 1 from public.gm_r27_raffle_approvals where campaign_id=p_campaign) then
  -- Explicit, immutable per-campaign approval; preserve existing owner lock.
  return v_effective||'{"daily_surprise_button":true,"random_raffle":true,"raffle_tickets":true,"campaign_rules":true,"private_progress":true}'::jsonb;
 end if;
 return v_effective||'{"daily_surprise_button":false,"random_raffle":false,"raffle_tickets":false}'::jsonb;
end $$;

create or replace function public.gm_get_campaign_modules(p_owner uuid,p_campaign uuid)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare v_status text;v_override jsonb;v_revision integer;
begin
 select c.status,m.overrides,m.revision into v_status,v_override,v_revision
 from public.campaigns c
 join public.organizations o on o.id=c.organization_id
 left join public.gm_campaign_modules m on m.campaign_id=c.id
 where c.id=p_campaign and o.owner_id=p_owner;
 if not found then raise exception 'Campaign not found or unauthorized' using errcode='42501';end if;
 return jsonb_build_object('version',1,'campaign_id',p_campaign,'status',v_status,
   'revision',coalesce(v_revision,0),'overrides',coalesce(v_override,'{}'::jsonb),
   'defaults',public.gm_default_campaign_modules(p_campaign),
   'effective',public.gm_effective_campaign_modules(p_campaign),'module_status',(SELECT jsonb_object_agg(key,jsonb_build_object('enabled',value,'locked',key IN ('daily_surprise_button','random_raffle','raffle_tickets'),'lock_reason',CASE WHEN key IN ('daily_surprise_button','random_raffle','raffle_tickets') THEN CASE WHEN EXISTS(SELECT 1 FROM public.gm_r27_raffle_approvals WHERE campaign_id=p_campaign) THEN 'RAFFLE_APPROVED_FIXED' ELSE 'RAFFLE_DISABLED' END ELSE NULL END)) FROM jsonb_each(public.gm_effective_campaign_modules(p_campaign))));
end $$;
CREATE OR REPLACE FUNCTION public.gm_set_campaign_modules(
 p_owner uuid,p_campaign uuid,p_patch jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_campaign public.campaigns%rowtype;v_previous jsonb;v_next jsonb;
 v_defaults jsonb;v_key text;
BEGIN
 IF p_owner IS NULL OR p_campaign IS NULL OR p_patch IS NULL OR
    jsonb_typeof(p_patch)<>'object' OR octet_length(p_patch::text)>1024 THEN
  RAISE EXCEPTION 'Invalid module configuration' USING errcode='22023';END IF;
 IF (SELECT count(*) FROM jsonb_object_keys(p_patch))>21 THEN
  RAISE EXCEPTION 'Too many module overrides' USING errcode='22023';END IF;
 SELECT c.* INTO v_campaign FROM public.campaigns c
 JOIN public.organizations o ON o.id=c.organization_id
 WHERE c.id=p_campaign AND o.owner_id=p_owner FOR UPDATE OF c;
 IF NOT FOUND THEN RAISE EXCEPTION 'Campaign not found or unauthorized' USING errcode='42501';END IF;
 IF EXISTS(SELECT 1 FROM jsonb_each(p_patch) j WHERE j.key IN ('daily_surprise_button','random_raffle','raffle_tickets') AND j.value='true'::jsonb) THEN RAISE EXCEPTION 'Raffle modules locked' USING errcode='P2302';END IF;
 IF p_patch @> '{"private_progress":false}'::jsonb AND EXISTS(SELECT 1 FROM public.gm_r27_raffle_approvals WHERE campaign_id=p_campaign) THEN RAISE EXCEPTION 'Raffle wallet requires private progress' USING errcode='23514';END IF;
 IF v_campaign.status NOT IN ('DRAFT','FREE_ACTIVE','LIVE') THEN
  RAISE EXCEPTION 'Campaign settings are read-only' USING errcode='23514';END IF;
 v_defaults:=public.gm_default_campaign_modules(p_campaign);
 FOR v_key IN SELECT jsonb_object_keys(p_patch) LOOP
  IF v_key NOT IN ('countdown','mission_cards','goal_progress','group_leaderboard',
                   'approved_activity_feed','private_progress','personal_levels',
                   'streaks','daily_surprise_button','random_raffle',
                   'leader_change_alert','campaign_finish','big_screen_mode','share_buttons',
                   'campaign_rules','campaign_notifications',
                   'prize_gallery','dynamic_mission_spotlight',
                   'individual_leaderboard','raffle_tickets','team_challenges') OR
     jsonb_typeof(p_patch->v_key)<>'boolean' THEN
   RAISE EXCEPTION 'Module unavailable or blocked' USING errcode='22023';END IF;
  IF v_key IN ('goal_progress','group_leaderboard','streaks') AND
      p_patch->>v_key='true' AND (v_defaults->>v_key)::boolean=false THEN
   RAISE EXCEPTION 'Module incompatible with campaign' USING errcode='23514';END IF;
 END LOOP;
 SELECT overrides INTO v_previous FROM public.gm_campaign_modules WHERE campaign_id=p_campaign;
 v_previous:=coalesce(v_previous,'{}'::jsonb);
 v_next:=v_previous||p_patch;
 -- Cross-module contract: a leader change cannot be announced when the
 -- aggregate group board is disabled by campaign settings or structure.
 IF coalesce((v_next->>'leader_change_alert')::boolean,false) AND
    coalesce((v_next->>'group_leaderboard')::boolean,
             (v_defaults->>'group_leaderboard')::boolean) IS NOT TRUE THEN
  RAISE EXCEPTION 'Leader alerts require group leaderboard' USING errcode='23514';
 END IF;
 IF coalesce((v_next->>'team_challenges')::boolean,false) AND
    (v_defaults->>'group_leaderboard')::boolean IS NOT TRUE THEN
  RAISE EXCEPTION 'Team challenges require two eligible groups' USING errcode='23514';
 END IF;
 IF coalesce((v_next->>'team_challenges')::boolean,false) AND
    coalesce((v_next->>'group_leaderboard')::boolean,
             (v_defaults->>'group_leaderboard')::boolean) IS NOT TRUE THEN
  RAISE EXCEPTION 'Team challenges require group leaderboard' USING errcode='23514';
 END IF;
 IF v_next IS DISTINCT FROM v_previous THEN
  INSERT INTO public.gm_campaign_modules(campaign_id,overrides,updated_by)
  VALUES(p_campaign,v_next,p_owner)
  ON CONFLICT(campaign_id) DO UPDATE
   SET overrides=excluded.overrides,updated_by=excluded.updated_by,
       revision=public.gm_campaign_modules.revision+1,updated_at=clock_timestamp();
  INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata)
  VALUES(v_campaign.organization_id,p_campaign,p_owner,'campaign.modules.updated',p_campaign,
   jsonb_build_object('version',1,'changed_keys',(SELECT jsonb_agg(key ORDER BY key)
    FROM jsonb_object_keys(p_patch) AS k(key))));
  UPDATE public.gm_public_snapshot_jobs
   SET next_due_at='-infinity'::timestamptz,config_hash=NULL,published_at=NULL,
       updated_at=clock_timestamp()
   WHERE campaign_id=p_campaign;
 END IF;
 RETURN public.gm_get_campaign_modules(p_owner,p_campaign);
END $$;


-- Shared internal picker for the final and daily draws. The callers own authorization,
-- frozen rules, campaign/run locks, idempotency and result persistence. Do not expose as an API.
-- NULL day selects the whole run; exclusions remove previous winners within this draw.
CREATE FUNCTION public.gm_raffle_pick_ticket(p_campaign uuid,p_run uuid,p_day date,p_excluded uuid[])
RETURNS TABLE(ticket_id uuid,winner_profile uuid,eligible_tickets integer,selected_index integer,entropy bytea)
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE n bigint; lim numeric; sample numeric; k integer;
BEGIN
 IF p_campaign IS NULL OR p_run IS NULL OR p_excluded IS NULL OR array_position(p_excluded,NULL::uuid) IS NOT NULL OR cardinality(p_excluded)>50 THEN
  RAISE EXCEPTION 'Invalid ticket scope' USING errcode='22023';END IF;
 SELECT count(*) INTO n FROM public.gm_daily_surprise_claims t
  WHERE t.campaign_id=p_campaign AND t.run_id=p_run AND (p_day IS NULL OR t.campaign_day=p_day) AND NOT(t.profile_id=ANY(p_excluded));
 IF n>500000 THEN RAISE EXCEPTION 'Too many tickets' USING errcode='23514';END IF;
 IF n=0 THEN RETURN;END IF;
 -- Unbiased bounded crypto sample from 2^64, identical for both callers.
 lim:=floor(18446744073709551616::numeric/n)*n;
 LOOP
  entropy:=extensions.gen_random_bytes(8);sample:=0;
  FOR k IN 0..7 LOOP sample:=sample*256+get_byte(entropy,k);END LOOP;
  EXIT WHEN sample<lim;
 END LOOP;
 eligible_tickets:=n::integer;selected_index:=mod(sample,n)::integer;
 SELECT t.id,t.profile_id INTO ticket_id,winner_profile FROM public.gm_daily_surprise_claims t
  WHERE t.campaign_id=p_campaign AND t.run_id=p_run AND (p_day IS NULL OR t.campaign_day=p_day) AND NOT(t.profile_id=ANY(p_excluded))
  ORDER BY t.profile_id,t.campaign_day,t.id OFFSET selected_index LIMIT 1;
 IF ticket_id IS NULL THEN RAISE EXCEPTION 'Ticket lookup failed' USING errcode='40001';END IF;
 RETURN NEXT;
END $$;
REVOKE ALL ON FUNCTION public.gm_raffle_pick_ticket(uuid,uuid,date,uuid[]) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_raffle_pick_ticket(uuid,uuid,date,uuid[]) TO service_role;

CREATE OR REPLACE FUNCTION public.gm_raffle_draw(
 p_owner uuid,p_run uuid,p_request_id uuid,p_prize_name text,p_terms text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_campaign uuid;v_org uuid;v_existing public.gm_raffle_draws%rowtype;
 v_run public.campaign_runs%rowtype;v_flags jsonb;v_count integer;v_index integer;
 v_id uuid;v_ticket uuid;v_entropy bytea;
 v_terms text;v_prize text;v_hash text;
BEGIN
 IF p_owner IS NULL OR p_run IS NULL OR p_request_id IS NULL THEN
  RAISE EXCEPTION 'Invalid draw request' USING errcode='22023';END IF;
 v_prize:=btrim(coalesce(p_prize_name,''));v_terms:=btrim(coalesce(p_terms,''));
 IF char_length(v_prize) NOT BETWEEN 3 AND 100 OR
    char_length(v_terms) NOT BETWEEN 40 AND 2000 OR
    octet_length(v_terms)>4000 THEN
  RAISE EXCEPTION 'Prize and terms required' USING errcode='22023';END IF;
 v_hash:=encode(extensions.digest(convert_to(v_terms,'UTF8'),'sha256'),'hex');
 -- Lock campaign+run against concurrent status transitions, cancellation,
 -- another draw, and the final daily claim. No locks on individual viewers.
 SELECT r.* INTO v_run FROM public.campaign_runs r
 JOIN public.campaigns c ON c.id=r.campaign_id
 JOIN public.organizations o ON o.id=c.organization_id
 WHERE r.id=p_run AND o.owner_id=p_owner AND c.status NOT IN ('CANCELLED')
 FOR UPDATE OF r,c;
 IF NOT FOUND THEN RAISE EXCEPTION 'Run not found or unauthorized' USING errcode='42501';END IF;
 v_campaign:=v_run.campaign_id;
 SELECT organization_id INTO v_org FROM public.campaigns WHERE id=v_campaign;
 -- Same retry after a successful commit returns the receipt without redrawing.
 SELECT * INTO v_existing FROM public.gm_raffle_draws WHERE run_id=p_run;
 IF FOUND THEN
  IF v_existing.request_id=p_request_id AND v_existing.prize_name=v_prize AND
      v_existing.terms_sha256=v_hash THEN
    RETURN jsonb_build_object('id',v_existing.id,'run_id',p_run,
     'winning_claim_id',v_existing.winning_claim_id,
     'eligible_tickets',v_existing.eligible_tickets,
     'selected_index',v_existing.selected_index,
     'entropy_hex',v_existing.entropy_hex,
     'terms_sha256',v_existing.terms_sha256,
     'algorithm',v_existing.algorithm,'already_drawn',true);
  END IF;
  RAISE EXCEPTION 'A different raffle draw is already recorded' USING errcode='23505';
 END IF;
 IF v_run.status='CANCELLED' OR clock_timestamp()<v_run.ends_at THEN
  RAISE EXCEPTION 'Registration must be closed before drawing' USING errcode='23514';END IF;
 v_flags:=public.gm_effective_campaign_modules(v_campaign);
 IF coalesce((v_flags->>'random_raffle')::boolean,false) IS NOT TRUE THEN
  RAISE EXCEPTION 'Raffle is disabled for this campaign' USING errcode='23514';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.gm_r27_raffle_approvals a WHERE a.campaign_id=v_campaign AND a.prize_name=v_prize AND a.terms_sha256=v_hash) THEN
  RAISE EXCEPTION 'Draw terms or prize do not match pre-approved rules' USING errcode='23514';END IF;
 SELECT pick.ticket_id,pick.eligible_tickets,pick.selected_index,pick.entropy INTO v_ticket,v_count,v_index,v_entropy
 FROM public.gm_raffle_pick_ticket(v_campaign,p_run,NULL,ARRAY[]::uuid[]) pick;
 IF NOT FOUND THEN RAISE EXCEPTION 'Raffle ticket count out of supported range' USING errcode='23514';END IF;
 INSERT INTO public.gm_raffle_draws(campaign_id,run_id,request_id,requested_by,
  prize_name,terms_text,terms_sha256,winning_claim_id,eligible_tickets,
  selected_index,entropy_hex)
 VALUES(v_campaign,p_run,p_request_id,p_owner,v_prize,v_terms,v_hash,v_ticket,
  v_count,v_index,encode(v_entropy,'hex')) RETURNING id INTO v_id;
 INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata)
 VALUES(v_org,v_campaign,p_owner,'raffle.draw.recorded',v_id,
  jsonb_build_object('run_id',p_run,'ticket_count',v_count,'terms_sha256',v_hash,
    'algorithm','crypto_rejection_sampling_64bit_v1'));
 RETURN jsonb_build_object('id',v_id,'run_id',p_run,'winning_claim_id',v_ticket,
  'eligible_tickets',v_count,'selected_index',v_index,'entropy_hex',encode(v_entropy,'hex'),
  'terms_sha256',v_hash,'algorithm','crypto_rejection_sampling_64bit_v1',
  'already_drawn',false);
END $$;

-- Once a draw is recorded, its eligibility window cannot be extended or reopened.
CREATE FUNCTION public.gm_r27_guard_drawn_run() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM public.gm_raffle_draws WHERE run_id=OLD.id) AND
   (NEW.starts_at IS DISTINCT FROM OLD.starts_at OR NEW.ends_at IS DISTINCT FROM OLD.ends_at OR (NEW.status='ACTIVE' AND OLD.status<>'ACTIVE')) THEN
  RAISE EXCEPTION 'A drawn run cannot change its eligibility window' USING errcode='23514';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.gm_r27_guard_drawn_run() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER gm_r27_drawn_run_guard BEFORE UPDATE ON public.campaign_runs FOR EACH ROW EXECUTE FUNCTION public.gm_r27_guard_drawn_run();
REVOKE ALL ON FUNCTION public.gm_effective_campaign_modules(uuid),public.gm_get_campaign_modules(uuid,uuid),public.gm_set_campaign_modules(uuid,uuid,jsonb),public.gm_raffle_draw(uuid,uuid,uuid,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_effective_campaign_modules(uuid),public.gm_get_campaign_modules(uuid,uuid),public.gm_set_campaign_modules(uuid,uuid,jsonb),public.gm_raffle_draw(uuid,uuid,uuid,text,text) TO service_role;
COMMIT;
