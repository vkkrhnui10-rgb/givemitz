-- Candidate only; requires PG17 acceptance. No deployment in R5.
BEGIN;
CREATE TABLE public.gm_r5_milestones (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 campaign_id uuid NOT NULL REFERENCES public.campaigns(id) ON DELETE CASCADE,
 run_id uuid NOT NULL REFERENCES public.campaign_runs(id) ON DELETE CASCADE,
 kind text NOT NULL CHECK(kind IN ('amount','percent','participants')),
 unit text NOT NULL CHECK(length(unit) BETWEEN 1 AND 60),
 metric_key text NOT NULL CHECK(length(metric_key)<=60),
 threshold bigint NOT NULL CHECK(threshold BETWEEN 1 AND 9007199254740991),
 goal_basis numeric NOT NULL DEFAULT 0 CHECK(goal_basis>=0),
 observed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 published_at timestamptz,
 UNIQUE(campaign_id,run_id,kind,metric_key,threshold,goal_basis)
);
ALTER TABLE public.gm_r5_milestones ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gm_r5_milestones FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON public.gm_r5_milestones TO service_role;
CREATE FUNCTION public.gm_r5_milestone_json(m public.gm_r5_milestones) RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT jsonb_build_object('id',m.id,'kind',m.kind,'threshold',m.threshold,'unit',m.unit,'observed_at',m.observed_at)
$$;
CREATE FUNCTION public.gm_r5_milestones(p_actor uuid,p_campaign uuid,p_action text,p_id uuid DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE d jsonb; r uuid; m public.gm_r5_milestones%ROWTYPE; k text; total numeric; goal numeric; key_unit text; n numeric; scope jsonb;
BEGIN
 IF NOT public.gm_s46_actor_allowed(p_actor) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 -- Existing studio permission + campaign lock. No group-scoped campaign-wide metrics.
 d:=public.gm_s43_studio(p_actor,p_campaign,NULL);
 IF coalesce((d->>'group_scoped')::boolean,true) THEN RAISE EXCEPTION 'Group milestones not enabled' USING errcode='42501'; END IF;
 IF d->>'status' NOT IN ('LIVE','FREE_ACTIVE','ENDED') OR (d->>'starts_at')::timestamptz>now() THEN RAISE EXCEPTION 'Campaign unavailable' USING errcode='23514'; END IF;
 SELECT id INTO r FROM public.campaign_runs WHERE campaign_id=p_campaign ORDER BY created_at DESC,id DESC LIMIT 1;
 IF r IS NULL THEN RAISE EXCEPTION 'Run unavailable' USING errcode='23514'; END IF;
 goal:=coalesce((d->>'goal')::numeric,0);key_unit:=d->>'goal_unit';
 IF p_action='list' THEN
  -- Deterministic milestones, observed on first authorized discovery; not a historical crossing timestamp.
  FOR k,total IN SELECT key,(value#>>'{}')::numeric FROM jsonb_each(coalesce(d->'impact','{}'::jsonb)) WHERE length(key) BETWEEN 1 AND 60 ORDER BY key LIMIT 8 LOOP
   INSERT INTO public.gm_r5_milestones(campaign_id,run_id,kind,unit,metric_key,threshold)
   SELECT p_campaign,r,'amount',k,k,v FROM unnest(ARRAY[100,500,1000,2500,5000,10000,25000,50000,100000,250000,500000,1000000]::bigint[]) v WHERE total>=v ON CONFLICT DO NOTHING;
  END LOOP;
  INSERT INTO public.gm_r5_milestones(campaign_id,run_id,kind,unit,metric_key,threshold)
  SELECT p_campaign,r,'participants','משתתפים רשומים','',v FROM unnest(ARRAY[10,25,50,100,250,500,1000]::bigint[]) v WHERE (d->>'participants')::numeric>=v ON CONFLICT DO NOTHING;
  IF goal>0 AND length(key_unit) BETWEEN 1 AND 60 THEN
   INSERT INTO public.gm_r5_milestones(campaign_id,run_id,kind,unit,metric_key,threshold,goal_basis)
   SELECT p_campaign,r,'percent','מהיעד',key_unit,v,goal FROM unnest(ARRAY[25,50,75,90,100]::bigint[]) v WHERE coalesce((d->'impact'->>key_unit)::numeric,0)*100>=v*goal ON CONFLICT DO NOTHING;
  END IF;
  RETURN (SELECT coalesce(jsonb_agg(public.gm_r5_milestone_json(x) ORDER BY x.observed_at DESC,x.threshold DESC,x.id),'[]'::jsonb) FROM (SELECT * FROM public.gm_r5_milestones a WHERE campaign_id=p_campaign AND run_id=r AND published_at IS NULL AND CASE kind WHEN 'participants' THEN (d->>'participants')::numeric>=threshold WHEN 'amount' THEN coalesce((d->'impact'->>metric_key)::numeric,0)>=threshold ELSE goal>0 AND goal=goal_basis AND key_unit=metric_key AND coalesce((d->'impact'->>metric_key)::numeric,0)*100>=threshold*goal END ORDER BY observed_at DESC,threshold DESC,id LIMIT 120) x);
 END IF;
 IF p_action NOT IN ('verify','mark-published') OR p_id IS NULL THEN RAISE EXCEPTION 'Invalid action' USING errcode='22023'; END IF;
 SELECT * INTO m FROM public.gm_r5_milestones WHERE id=p_id AND campaign_id=p_campaign AND run_id=r FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Milestone unavailable' USING errcode='42501'; END IF;
 IF m.kind='amount' THEN n:=coalesce((d->'impact'->>m.metric_key)::numeric,0);
 ELSIF m.kind='participants' THEN n:=(d->>'participants')::numeric;
 ELSE IF goal<=0 OR goal IS DISTINCT FROM m.goal_basis OR key_unit IS DISTINCT FROM m.metric_key THEN RAISE EXCEPTION 'Goal changed' USING errcode='23514'; END IF;n:=coalesce((d->'impact'->>m.metric_key)::numeric,0)*100/goal; END IF;
 IF n IS NULL OR n<m.threshold THEN RAISE EXCEPTION 'Milestone no longer reached' USING errcode='23514'; END IF;
 IF p_action='mark-published' THEN
  IF NOT public.gm_s42_owner(p_actor,p_campaign) THEN RAISE EXCEPTION 'Owner required' USING errcode='42501'; END IF;
  UPDATE public.gm_r5_milestones SET published_at=coalesce(published_at,clock_timestamp()) WHERE id=m.id;
 END IF;
 RETURN public.gm_r5_milestone_json(m);
END $$;
REVOKE ALL ON FUNCTION public.gm_r5_milestone_json(public.gm_r5_milestones),public.gm_r5_milestones(uuid,uuid,text,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r5_milestone_json(public.gm_r5_milestones),public.gm_r5_milestones(uuid,uuid,text,uuid) TO service_role;
-- Verify frozen milestone against actual server state before persistence, under existing campaign lock.
DO $$ DECLARE src text; anchor text:=$a$ IF doc.id IS NULL AND p_version<>0 THEN$a$; patch text:=$b$
 IF p_document->'schema'='2'::jsonb AND p_document->'meta'->'milestone' IS NOT NULL AND p_document->'meta'->'milestone'<>'null'::jsonb THEN
  IF public.gm_r5_milestones(p_actor,p_campaign,'verify',(p_document->'meta'->'milestone'->>'id')::uuid) IS DISTINCT FROM p_document->'meta'->'milestone' THEN
   RAISE EXCEPTION 'Milestone conflict' USING errcode='23514';
  END IF;
 END IF;
$b$; BEGIN
 src:=pg_get_functiondef('public.gm_s47_document(uuid,uuid,text,uuid,integer,text,jsonb)'::regprocedure);
 IF (length(src)-length(replace(src,anchor,'')))/length(anchor)<>1 THEN RAISE EXCEPTION 'R13 studio save source drift';END IF;
 EXECUTE replace(src,anchor,patch||anchor);
END $$;
COMMIT;
