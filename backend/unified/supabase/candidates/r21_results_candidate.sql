-- Candidate only. Never add to automatic migration chain before PG17 acceptance.
-- A certification is an immutable historical snapshot, NOT a public award or a write freeze.
BEGIN;
CREATE TABLE public.gm_r21_result_certificates (
 campaign_id uuid NOT NULL REFERENCES public.campaigns(id),
 version integer NOT NULL CHECK(version>0), request_id uuid NOT NULL,
 approved_by uuid NOT NULL REFERENCES auth.users(id), approved_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 digest text NOT NULL CHECK(digest ~ '^[0-9a-f]{64}$'), payload jsonb NOT NULL CHECK(jsonb_typeof(payload)='object'),
 PRIMARY KEY(campaign_id,version), UNIQUE(campaign_id,request_id)
);
ALTER TABLE public.gm_r21_result_certificates ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gm_r21_result_certificates FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT ON public.gm_r21_result_certificates TO service_role;
-- STABLE keeps the source reads in a single statement snapshot. No participant names or proof media.
CREATE FUNCTION public.gm_r21_result_snapshot(p_actor uuid,p_campaign uuid) RETURNS jsonb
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
 -- Only group score leaders, never prize recipients. All positive-score ties retained.
 RETURN result||jsonb_build_object('group_score_leaders',CASE WHEN c.competition_mode IN ('group','both') THEN (SELECT coalesce(jsonb_agg(g->>'id' ORDER BY g->>'id'),'[]') FROM jsonb_array_elements(result->'groups') g WHERE (g->>'points')::numeric>0 AND (g->>'points')::numeric=(SELECT max((x->>'points')::numeric) FROM jsonb_array_elements(result->'groups') x)) ELSE '[]'::jsonb END);
END $$;
CREATE FUNCTION public.gm_r21_results(p_actor uuid,p_campaign uuid,p_action text,p_request uuid,p_digest text,p_version integer) RETURNS jsonb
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
  IF snap IS NULL OR (snap->>'pending')::bigint<>0 OR h IS DISTINCT FROM p_digest OR v<>p_version OR h=last_row.digest THEN RAISE EXCEPTION 'Results changed or pending' USING errcode='23514';END IF;
  INSERT INTO public.gm_r21_result_certificates(campaign_id,version,request_id,approved_by,digest,payload) VALUES(p_campaign,v+1,p_request,p_actor,h,snap) RETURNING * INTO last_row;
  v:=last_row.version;
 END IF;
 RETURN jsonb_build_object('snapshot',snap,'digest',h,'version',v,'eligible',coalesce((snap->>'pending')::bigint=0,false),
 'certificate',CASE WHEN last_row.version IS NULL THEN NULL ELSE jsonb_build_object('version',last_row.version,'digest',last_row.digest,'approved_at',last_row.approved_at,'payload',last_row.payload) END,
 'current_matches_certificate',coalesce(h=last_row.digest,false),'replayed',replay.request_id IS NOT NULL,
 'approved_request_version',CASE WHEN replay.request_id IS NOT NULL THEN replay.version WHEN p_action='approve' THEN v ELSE NULL END,
 'public_final',false);
END $$;
REVOKE ALL ON FUNCTION public.gm_r21_result_snapshot(uuid,uuid),public.gm_r21_results(uuid,uuid,text,uuid,text,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r21_result_snapshot(uuid,uuid),public.gm_r21_results(uuid,uuid,text,uuid,text,integer) TO service_role;
COMMIT;
