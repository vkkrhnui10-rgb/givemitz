-- Disposable PG17 candidate only. Not a migration or a production activation.
-- Single authoritative score ledger; no scheduled jobs or separate points wallet.
BEGIN;
CREATE TABLE public.gm_r33_bonus_windows(
 campaign_id uuid PRIMARY KEY REFERENCES public.campaigns(id) ON DELETE RESTRICT,
 version integer NOT NULL CHECK(version BETWEEN 1 AND 2147483646),
 windows jsonb NOT NULL CHECK(jsonb_typeof(windows)='array' AND jsonb_array_length(windows)<=5 AND octet_length(windows::text)<=1000)
);
ALTER TABLE public.gm_r33_bonus_windows ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gm_r33_bonus_windows FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT,UPDATE ON public.gm_r33_bonus_windows TO service_role;
-- Freeze settings before the first run. Absolute UTC windows never recur automatically.
CREATE FUNCTION public.gm_r33_bonus_config(p_actor uuid,p_campaign uuid,p_action text,p_version integer,p_windows jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE c public.campaigns%ROWTYPE; cfg public.gm_r33_bonus_windows%ROWTYPE; editable boolean; w jsonb; start_at timestamptz; end_at timestamptz; prev_end timestamptz; canonical jsonb:='[]'::jsonb;
BEGIN
 IF NOT public.gm_s46_actor_allowed(p_actor) OR NOT public.gm_s42_owner(p_actor,p_campaign) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 IF p_action='save' THEN SELECT * INTO c FROM public.campaigns WHERE id=p_campaign FOR UPDATE;
 ELSIF p_action='read' THEN SELECT * INTO c FROM public.campaigns WHERE id=p_campaign FOR SHARE;
 ELSE RAISE EXCEPTION 'Invalid action' USING errcode='22023'; END IF;
 IF NOT FOUND THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 editable:=c.status='DRAFT' AND NOT EXISTS(SELECT 1 FROM public.campaign_runs WHERE campaign_id=p_campaign);
 SELECT * INTO cfg FROM public.gm_r33_bonus_windows WHERE campaign_id=p_campaign;
 IF p_action='save' THEN
  IF NOT editable THEN RAISE EXCEPTION 'Bonus rules frozen' USING errcode='23514'; END IF;
  IF p_version IS DISTINCT FROM coalesce(cfg.version,0) OR p_version>=2147483646 THEN RAISE EXCEPTION 'Version conflict' USING errcode='23505'; END IF;
  IF jsonb_typeof(p_windows) IS DISTINCT FROM 'array' OR octet_length(p_windows::text)>1000 THEN RAISE EXCEPTION 'Invalid windows' USING errcode='22023'; END IF;
  IF jsonb_array_length(p_windows)>5 THEN RAISE EXCEPTION 'Too many windows' USING errcode='22023'; END IF;
  FOR w IN SELECT value FROM jsonb_array_elements(p_windows) ORDER BY value->>'starts_at' LOOP
   IF jsonb_typeof(w) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Invalid window' USING errcode='22023'; END IF;
   IF (SELECT count(*) FROM jsonb_object_keys(w))<>2 OR jsonb_typeof(w->'starts_at') IS DISTINCT FROM 'string' OR jsonb_typeof(w->'ends_at') IS DISTINCT FROM 'string' OR w->>'starts_at' !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$' OR w->>'ends_at' !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$' THEN RAISE EXCEPTION 'Invalid window' USING errcode='22023'; END IF;
   start_at:=(w->>'starts_at')::timestamptz;end_at:=(w->>'ends_at')::timestamptz;
   IF to_char(start_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')<>w->>'starts_at' OR to_char(end_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')<>w->>'ends_at' OR start_at<clock_timestamp() OR end_at<=start_at OR end_at-start_at>interval '24 hours' OR (prev_end IS NOT NULL AND start_at<prev_end) THEN RAISE EXCEPTION 'Invalid or overlapping window' USING errcode='22023'; END IF;
   canonical:=canonical||jsonb_build_array(w);prev_end:=end_at;
  END LOOP;
  INSERT INTO public.gm_r33_bonus_windows(campaign_id,version,windows) VALUES(p_campaign,p_version+1,canonical)
  ON CONFLICT(campaign_id) DO UPDATE SET version=excluded.version,windows=excluded.windows RETURNING * INTO cfg;
  INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata) VALUES(c.organization_id,p_campaign,p_actor,'bonus.windows.saved',p_campaign,jsonb_build_object('version',cfg.version,'windows',cfg.windows));
 END IF;
 RETURN jsonb_build_object('campaign_id',p_campaign,'editable',editable,'version',coalesce(cfg.version,0),'multiplier',2,'windows',coalesce(cfg.windows,'[]'::jsonb));
END $$;
REVOKE ALL ON FUNCTION public.gm_r33_bonus_config(uuid,uuid,text,integer,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r33_bonus_config(uuid,uuid,text,integer,jsonb) TO service_role;
-- Keep the existing unique submission_id, all consumers see one final amount.
-- Audit base and actual extra points on the same immutable row. Legacy rows unchanged.
ALTER TABLE public.score_ledger ADD COLUMN gm_r33_bonus_base bigint CHECK(gm_r33_bonus_base>=0 AND gm_r33_bonus_base<=amount);
CREATE FUNCTION public.gm_r33_apply_bonus() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
DECLARE received timestamptz; configured jsonb;
BEGIN
 SELECT windows INTO configured FROM public.gm_r33_bonus_windows WHERE campaign_id=NEW.campaign_id;
 IF configured IS NULL OR configured='[]'::jsonb THEN RETURN NEW; END IF;
 SELECT s.created_at INTO received FROM public.submissions s JOIN public.campaign_runs r ON r.id=s.run_id AND r.campaign_id=s.campaign_id WHERE s.id=NEW.submission_id AND s.run_id=NEW.run_id AND s.campaign_id=NEW.campaign_id AND s.profile_id=NEW.profile_id AND s.status='APPROVED' AND s.created_at>=r.starts_at AND s.created_at<r.ends_at;
 IF received IS NOT NULL AND EXISTS(SELECT 1 FROM jsonb_array_elements(configured) w WHERE received>=(w->>'starts_at')::timestamptz AND received<(w->>'ends_at')::timestamptz) THEN
  NEW.gm_r33_bonus_base:=NEW.amount;
  NEW.amount:=least(NEW.amount*2,100000000::bigint);
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.gm_r33_apply_bonus() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER gm_r33_bonus_before_insert BEFORE INSERT ON public.score_ledger FOR EACH ROW EXECUTE FUNCTION public.gm_r33_apply_bonus();
COMMIT;
