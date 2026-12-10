-- GiveMitz S34: one complete, owner-only management read surface.
-- No global service-role scans, no public report reads, no new viewer queries.
-- Three bounded RPCs use the same ownership predicate as approval/rejection.
-- No secrets, contact data, or credential hashes are returned.

CREATE OR REPLACE FUNCTION public.gm_admin_mission_catalog(
 p_owner uuid, p_campaign uuid
) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path=public,pg_temp AS $$
DECLARE v_status text; v_rows jsonb;
BEGIN
 SELECT c.status INTO v_status FROM public.campaigns c
 JOIN public.organizations o ON o.id=c.organization_id
 WHERE c.id=p_campaign AND o.owner_id=p_owner;
 IF NOT FOUND THEN RAISE EXCEPTION 'Campaign not found or unauthorized' USING errcode='42501'; END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object(
  'id',m.id,'title',m.title,'activity_key',m.activity_key,
  'impact_unit',m.impact_unit,'step_size',m.step_size,
  'points_per_step',m.points_per_step,'entries_per_step',m.entries_per_step,
  'verify_mode',m.verify_mode,'is_active',m.is_active,'version',m.version,
  'field_schema',m.field_schema,'created_at',m.created_at
 ) ORDER BY m.created_at,m.id),'[]'::jsonb) INTO v_rows
 FROM public.missions m WHERE m.campaign_id=p_campaign;
 RETURN jsonb_build_object('campaign_id',p_campaign,'campaign_status',v_status,
    'editable',v_status='DRAFT','missions',v_rows);
END $$;

-- Keyset pagination: deterministic (created_at, id), no unbounded offset.
-- Answers/alias are private to the authenticated owner, never CDN-visible.
CREATE OR REPLACE FUNCTION public.gm_admin_submission_queue(
 p_owner uuid,p_campaign uuid,p_status text DEFAULT 'PENDING',
 p_before_at timestamptz DEFAULT NULL,p_before_id uuid DEFAULT NULL,
 p_limit integer DEFAULT 20
) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path=public,pg_temp AS $$
DECLARE v_data jsonb;v_count integer;v_last jsonb;v_more boolean;
BEGIN
 IF p_campaign IS NULL OR p_owner IS NULL OR p_status IS NULL OR
    p_status NOT IN ('ALL','PENDING','APPROVED','REJECTED') OR
    p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 50 OR
    ((p_before_at IS NULL) <> (p_before_id IS NULL)) THEN
  RAISE EXCEPTION 'Invalid report query' USING errcode='22023';
 END IF;
 IF NOT EXISTS(SELECT 1 FROM public.campaigns c JOIN public.organizations o
    ON o.id=c.organization_id WHERE c.id=p_campaign AND o.owner_id=p_owner) THEN
  RAISE EXCEPTION 'Campaign not found or unauthorized' USING errcode='42501';
 END IF;
 WITH page AS MATERIALIZED (
  SELECT s.id,s.run_id,s.mission_id,s.profile_id,s.status,s.quantity,
   s.answers,s.created_at,s.decided_at,s.decision_reason,
   m.title AS mission_title,p.alias AS participant_alias,
   g.name AS group_name
  FROM public.submissions s
  JOIN public.missions m ON m.id=s.mission_id AND m.campaign_id=s.campaign_id
  JOIN public.participant_profiles p ON p.id=s.profile_id AND p.campaign_id=s.campaign_id
  LEFT JOIN public.campaign_groups g ON g.id=p.group_id AND g.campaign_id=s.campaign_id
  WHERE s.campaign_id=p_campaign AND (p_status='ALL' OR s.status=p_status)
   AND (p_before_at IS NULL OR (s.created_at,s.id)<(p_before_at,p_before_id))
  ORDER BY s.created_at DESC,s.id DESC LIMIT (p_limit+1)
 ), numbered AS (
   SELECT row_number() OVER (ORDER BY created_at DESC,id DESC) AS n,* FROM page
 )
 SELECT coalesce(jsonb_agg(jsonb_build_object(
     'id',id,'run_id',run_id,'mission_id',mission_id,'mission_title',mission_title,
     'profile_id',profile_id,'participant_alias',participant_alias,'group_name',group_name,
     'status',status,'quantity',quantity,'answers',answers,
     'created_at',created_at,'decided_at',decided_at,'decision_reason',decision_reason
   ) ORDER BY created_at DESC,id DESC) FILTER (WHERE n<=p_limit),'[]'::jsonb),
   count(*)::integer INTO v_data,v_count FROM numbered;
 v_more:=v_count>p_limit;
 IF v_more THEN v_last:=jsonb_build_object(
   'before_at',v_data->-1->>'created_at','before_id',v_data->-1->>'id');
 END IF;
 RETURN jsonb_build_object('campaign_id',p_campaign,'status_filter',p_status,
   'submissions',v_data,'has_more',v_more,'next_cursor',v_last,
   'page_limit',p_limit);
END $$;

-- Report facts come from authoritative ledgers and real submission statuses.
-- Impact is kept per unit; never add chapters/hours/actions into one total.
-- Daily activity is grouped by campaign-local date, bounded to 31 buckets.
CREATE OR REPLACE FUNCTION public.gm_admin_campaign_analytics(
 p_owner uuid,p_campaign uuid
) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path=public,pg_temp AS $$
DECLARE c public.campaigns%ROWTYPE;r public.campaign_runs%ROWTYPE;
 v_reports jsonb;v_ledger jsonb;v_daily jsonb;v_missions jsonb;v_impact jsonb;
BEGIN
 SELECT ca.* INTO c FROM public.campaigns ca JOIN public.organizations o
   ON o.id=ca.organization_id WHERE ca.id=p_campaign AND o.owner_id=p_owner;
 IF NOT FOUND THEN RAISE EXCEPTION 'Campaign not found or unauthorized' USING errcode='42501';END IF;
 SELECT * INTO r FROM public.campaign_runs WHERE campaign_id=p_campaign
   ORDER BY created_at DESC,id DESC LIMIT 1;
 IF NOT FOUND THEN RETURN jsonb_build_object('campaign_id',p_campaign,
  'available',false,'reason','NO_RUN','campaign_status',c.status);END IF;
 SELECT jsonb_build_object('submitted',count(*),
   'pending',count(*) FILTER (WHERE status='PENDING'),
   'approved',count(*) FILTER (WHERE status='APPROVED'),
   'rejected',count(*) FILTER (WHERE status='REJECTED')) INTO v_reports
 FROM public.submissions WHERE run_id=r.id AND campaign_id=p_campaign;
 SELECT jsonb_build_object(
   'participants',(SELECT count(*) FROM public.participations WHERE run_id=r.id),
   'approved_points',(SELECT coalesce(sum(amount),0) FROM public.score_ledger WHERE run_id=r.id),
   'reward_tickets',(SELECT coalesce(sum(amount),0) FROM public.reward_ledger WHERE run_id=r.id),
   'daily_bonus_tickets',(SELECT count(*) FROM public.gm_daily_surprise_claims WHERE run_id=r.id)
 ) INTO v_ledger;
 SELECT coalesce(jsonb_agg(jsonb_build_object('date',x.day,'approved',x.approved)
   ORDER BY x.day),'[]'::jsonb) INTO v_daily FROM (
    SELECT (s.decided_at AT TIME ZONE c.timezone)::date AS day,count(*) AS approved
    FROM public.submissions s WHERE s.run_id=r.id AND s.status='APPROVED'
      AND s.decided_at>=clock_timestamp()-interval '31 days'
    GROUP BY (s.decided_at AT TIME ZONE c.timezone)::date
    ORDER BY day DESC LIMIT 31
 ) x;
 SELECT coalesce(jsonb_agg(jsonb_build_object('mission_id',x.mission_id,
   'title',x.title,'approved',x.approved) ORDER BY x.approved DESC,x.title),'[]'::jsonb)
 INTO v_missions FROM (
  SELECT s.mission_id,m.title,count(*) AS approved FROM public.submissions s
    JOIN public.missions m ON m.id=s.mission_id AND m.campaign_id=p_campaign
    WHERE s.run_id=r.id AND s.status='APPROVED'
    GROUP BY s.mission_id,m.title ORDER BY approved DESC,m.title LIMIT 20
 ) x;
 SELECT coalesce(jsonb_agg(jsonb_build_object('unit',x.unit,'amount',x.amount)
    ORDER BY x.unit),'[]'::jsonb) INTO v_impact FROM (
    SELECT il.unit,sum(il.amount) AS amount FROM public.impact_ledger il
     WHERE il.run_id=r.id GROUP BY il.unit ORDER BY il.unit LIMIT 25
 ) x;
 RETURN jsonb_build_object('campaign_id',p_campaign,'run_id',r.id,
    'campaign_status',c.status,'run_status',r.status,'available',true,
    'reports',v_reports,'ledgers',v_ledger,'daily_approved',v_daily,
    'top_missions',v_missions,'impact_by_unit',v_impact,
    'generated_at',clock_timestamp());
END $$;

REVOKE ALL ON FUNCTION public.gm_admin_mission_catalog(uuid,uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.gm_admin_submission_queue(uuid,uuid,text,timestamptz,uuid,integer) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.gm_admin_campaign_analytics(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_admin_mission_catalog(uuid,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.gm_admin_submission_queue(uuid,uuid,text,timestamptz,uuid,integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.gm_admin_campaign_analytics(uuid,uuid) TO service_role;
