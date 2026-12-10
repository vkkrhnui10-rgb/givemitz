-- S27: tenant-scoped, one irrevocable END-OF-RUN DRAW per campaign run.
-- No payment, no scores, no new tickets: draws ONLY immutable S26 daily claims.
-- Requires per-campaign opt-in, explicit owner confirmation and campaign-specific
-- terms stored with the draw. Never publish winner details in a public snapshot.
-- Forward-only on isolated staging after transactional PostgreSQL 17 QA.

CREATE TABLE public.gm_raffle_draws (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 campaign_id uuid NOT NULL REFERENCES public.campaigns(id) ON DELETE RESTRICT,
 run_id uuid NOT NULL UNIQUE,
 request_id uuid NOT NULL,
 requested_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
 prize_name text NOT NULL CHECK (char_length(prize_name) BETWEEN 3 AND 100),
 terms_text text NOT NULL CHECK (char_length(terms_text) BETWEEN 40 AND 2000),
 terms_sha256 text NOT NULL CHECK (terms_sha256 ~ '^[a-f0-9]{64}$'),
 winning_claim_id uuid NOT NULL REFERENCES public.gm_daily_surprise_claims(id) ON DELETE RESTRICT,
 eligible_tickets integer NOT NULL CHECK (eligible_tickets BETWEEN 1 AND 500000),
 selected_index integer NOT NULL CHECK (selected_index >= 0 AND selected_index < eligible_tickets),
 entropy_hex text NOT NULL CHECK (entropy_hex ~ '^[a-f0-9]{16}$'),
 algorithm text NOT NULL DEFAULT 'crypto_rejection_sampling_64bit_v1'
   CHECK (algorithm = 'crypto_rejection_sampling_64bit_v1'),
 drawn_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CONSTRAINT gm_raffle_draw_run_campaign FOREIGN KEY (run_id,campaign_id)
  REFERENCES public.campaign_runs(id,campaign_id) ON DELETE RESTRICT
);
ALTER TABLE public.gm_raffle_draws ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.gm_raffle_draws FROM public,anon,authenticated;
REVOKE ALL ON TABLE public.gm_raffle_draws FROM service_role;
GRANT SELECT,INSERT ON TABLE public.gm_raffle_draws TO service_role;
CREATE TRIGGER immutable_gm_raffle_draws BEFORE UPDATE OR DELETE
 ON public.gm_raffle_draws FOR EACH ROW EXECUTE FUNCTION public.reject_ledger_mutation();
-- UNIQUE(run_id) already covers owner lookups. No extra index or per-viewer query.

CREATE OR REPLACE FUNCTION public.gm_default_campaign_modules(p_campaign uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT jsonb_build_object(
  'countdown',true,'mission_cards',true,
  'goal_progress',c.goal_amount IS NOT NULL,
  'group_leaderboard',c.strategy IN ('competition','both') AND
    (SELECT count(*) FROM public.campaign_groups g WHERE g.campaign_id=c.id)>=2,
  'approved_activity_feed',true,'private_progress',true,
  'personal_levels',true,'streaks',coalesce(c.duration_days,0)>=2,
  'daily_surprise_button',coalesce(c.duration_days,1)>=2,
  -- Never start a campaign with a chance draw silently enabled.
  'random_raffle',false
 ) FROM public.campaigns c WHERE c.id=p_campaign
$$;

CREATE OR REPLACE FUNCTION public.gm_set_campaign_modules(
 p_owner uuid,p_campaign uuid,p_patch jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_campaign public.campaigns%rowtype;v_previous jsonb;v_next jsonb;
 v_defaults jsonb;v_key text;
BEGIN
 IF p_owner IS NULL OR p_campaign IS NULL OR p_patch IS NULL OR
    jsonb_typeof(p_patch)<>'object' OR octet_length(p_patch::text)>512 THEN
  RAISE EXCEPTION 'Invalid module configuration' USING errcode='22023';END IF;
 IF (SELECT count(*) FROM jsonb_object_keys(p_patch))>10 THEN
  RAISE EXCEPTION 'Too many module overrides' USING errcode='22023';END IF;
 SELECT c.* INTO v_campaign FROM public.campaigns c
 JOIN public.organizations o ON o.id=c.organization_id
 WHERE c.id=p_campaign AND o.owner_id=p_owner FOR UPDATE OF c;
 IF NOT FOUND THEN RAISE EXCEPTION 'Campaign not found or unauthorized' USING errcode='42501';END IF;
 IF v_campaign.status NOT IN ('DRAFT','FREE_ACTIVE','LIVE') THEN
  RAISE EXCEPTION 'Campaign settings are read-only' USING errcode='23514';END IF;
 v_defaults:=public.gm_default_campaign_modules(p_campaign);
 FOR v_key IN SELECT jsonb_object_keys(p_patch) LOOP
  IF v_key NOT IN ('countdown','mission_cards','goal_progress','group_leaderboard',
                   'approved_activity_feed','private_progress','personal_levels',
                   'streaks','daily_surprise_button','random_raffle') OR
     jsonb_typeof(p_patch->v_key)<>'boolean' THEN
   RAISE EXCEPTION 'Module unavailable or blocked' USING errcode='22023';END IF;
  IF v_key IN ('goal_progress','group_leaderboard','streaks') AND
      p_patch->>v_key='true' AND (v_defaults->>v_key)::boolean=false THEN
   RAISE EXCEPTION 'Module incompatible with campaign' USING errcode='23514';END IF;
 END LOOP;
 SELECT overrides INTO v_previous FROM public.gm_campaign_modules WHERE campaign_id=p_campaign;
 v_previous:=coalesce(v_previous,'{}'::jsonb);
 v_next:=v_previous||p_patch;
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

CREATE OR REPLACE FUNCTION public.gm_public_campaign_modules(p_campaign uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT CASE WHEN c.status IN ('FREE_ACTIVE','LIVE','ENDED') THEN
   jsonb_build_object('version',4,'flags',public.gm_effective_campaign_modules(c.id))
 ELSE NULL END FROM public.campaigns c WHERE c.id=p_campaign
$$;

-- Owner-only, explicit request. Never called by a participant or CDN.
-- A single campaign run can produce ONE immutable winner receipt.
CREATE OR REPLACE FUNCTION public.gm_raffle_draw(
 p_owner uuid,p_run uuid,p_request_id uuid,p_prize_name text,p_terms text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_campaign uuid;v_org uuid;v_existing public.gm_raffle_draws%rowtype;
 v_run public.campaign_runs%rowtype;v_flags jsonb;v_count integer;v_index integer;
 v_id uuid;v_ticket uuid;v_entropy bytea;v_value numeric;v_limit numeric;
 v_terms text;v_prize text;v_hash text;v_byte integer;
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
 SELECT count(*) INTO v_count FROM public.gm_daily_surprise_claims WHERE run_id=p_run;
 IF v_count<1 OR v_count>500000 THEN
  RAISE EXCEPTION 'Raffle ticket count out of supported range' USING errcode='23514';END IF;
 -- No `random()`/ORDER BY random(): unbiased bounded crypto sample from 2^64.
 -- Avoid modulo bias by regenerating the sample above the largest multiple.
 v_limit:=floor(18446744073709551616::numeric/v_count)*v_count;
 LOOP
  v_entropy:=extensions.gen_random_bytes(8);v_value:=0;
  FOR v_byte IN 0..7 LOOP
   v_value:=v_value*256+get_byte(v_entropy,v_byte);
  END LOOP;
  EXIT WHEN v_value < v_limit;
 END LOOP;
 v_index:=mod(v_value,v_count)::integer;
 SELECT id INTO v_ticket FROM public.gm_daily_surprise_claims
  WHERE run_id=p_run ORDER BY profile_id,campaign_day OFFSET v_index LIMIT 1;
 IF v_ticket IS NULL THEN RAISE EXCEPTION 'Raffle ticket lookup failed' USING errcode='40001';END IF;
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
  'enabled',coalesce((v_flags->>'random_raffle')::boolean,false),
  'draw',CASE WHEN v_draw.id IS NOT NULL THEN jsonb_build_object(
     'id',v_draw.id,'prize_name',v_draw.prize_name,'winning_claim_id',v_draw.winning_claim_id,
     'winner_alias',v_winner,'terms_sha256',v_draw.terms_sha256,
     'eligible_tickets',v_draw.eligible_tickets,'entropy_hex',v_draw.entropy_hex,
     'selected_index',v_draw.selected_index,'algorithm',v_draw.algorithm,
     'drawn_at',v_draw.drawn_at) ELSE NULL END);
END $$;

REVOKE ALL ON FUNCTION public.gm_default_campaign_modules(uuid) FROM public,anon,authenticated;
REVOKE ALL ON FUNCTION public.gm_set_campaign_modules(uuid,uuid,jsonb) FROM public,anon,authenticated;
REVOKE ALL ON FUNCTION public.gm_public_campaign_modules(uuid) FROM public,anon,authenticated;
REVOKE ALL ON FUNCTION public.gm_raffle_draw(uuid,uuid,uuid,text,text) FROM public,anon,authenticated;
REVOKE ALL ON FUNCTION public.gm_raffle_admin_status(uuid,uuid) FROM public,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_raffle_draw(uuid,uuid,uuid,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.gm_raffle_admin_status(uuid,uuid) TO service_role;