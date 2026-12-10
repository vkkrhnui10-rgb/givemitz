-- W5 PROTOTYPE for the throwaway load DB only (tools/w5_load/bench_sequence.sh). NOT a candidate, never apply to staging.
-- The real change is requested from worker 1 in requests/ws-perf.md (new candidate with drift guard).
CREATE OR REPLACE FUNCTION public.gm_s45_team_dashboard(p_actor uuid, p_campaign uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE sc jsonb;g uuid;c public.campaigns%ROWTYPE;r public.campaign_runs%ROWTYPE;
BEGIN
 sc:=public.gm_s42_scope(p_actor,p_campaign,'read');g:=(sc->>'group_id')::uuid;
 SELECT * INTO c FROM public.campaigns WHERE id=p_campaign;SELECT * INTO r FROM public.campaign_runs WHERE campaign_id=c.id ORDER BY created_at DESC,id DESC LIMIT 1;
 RETURN jsonb_build_object('id',c.id,'name',c.name,'slug',c.slug,'role',sc->>'role','group_id',g,'status',c.status,'starts_at',r.starts_at,'ends_at',r.ends_at,'permissions',CASE WHEN sc->>'role'='owner' THEN '["read","review","studio","coach","missions","participants"]'::jsonb ELSE (SELECT to_jsonb(permissions) FROM public.gm_campaign_staff WHERE campaign_id=c.id AND user_id=p_actor AND active) END,'participants',(SELECT count(*) FROM public.participations a JOIN public.participant_profiles p ON p.id=a.profile_id AND p.campaign_id=a.campaign_id WHERE a.campaign_id=c.id AND p.campaign_id=c.id AND a.run_id=r.id AND (g IS NULL OR p.group_id=g)),'pending',(SELECT count(*) FROM public.submissions s JOIN public.participant_profiles p ON p.id=s.profile_id AND p.campaign_id=s.campaign_id WHERE s.campaign_id=c.id AND p.campaign_id=c.id AND s.run_id=r.id AND s.status='PENDING' AND (g IS NULL OR p.group_id=g)),'impact',(SELECT coalesce(jsonb_object_agg(unit,total),'{}') FROM (SELECT unit,sum(amount) total FROM public.impact_ledger WHERE run_id=r.id AND (g IS NULL OR group_id=g) GROUP BY unit) x),'points',(SELECT coalesce(sum(amount),0) FROM public.gm_effective_score_ledger WHERE run_id=r.id AND (g IS NULL OR group_id=g)));
END $function$

;
