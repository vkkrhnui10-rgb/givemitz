-- W5 PROTOTYPE for the throwaway load DB only (tools/w5_load/bench_sequence.sh). NOT a candidate, never apply to staging.
-- The real change is requested from worker 1 in requests/ws-perf.md (new candidate with drift guard).
CREATE OR REPLACE FUNCTION public.gm_public_snapshot_payload(p_campaign uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare c public.campaigns%rowtype; r public.campaign_runs%rowtype;
 v_now timestamptz:=clock_timestamp();
 v_count bigint;v_points bigint;v_approved bigint;v_impact numeric;v_by_unit jsonb;v_groups jsonb;v_feed jsonb;v_missions jsonb;v_group_options jsonb;
begin
  select * into c from public.campaigns where id=p_campaign
    and status in ('FREE_ACTIVE','LIVE','ENDED');
  if not found then return null;end if;
  select * into r from public.campaign_runs where campaign_id=p_campaign
    order by created_at desc limit 1;
  if not found then return null;end if;
  select count(*) into v_count from public.participations where run_id=r.id;
  select coalesce(sum(amount),0),count(*) FILTER (WHERE submission_id IS NOT NULL) into v_points,v_approved
    from public.gm_effective_score_ledger where run_id=r.id;
  -- Never add hours, chapters and actions into one misleading 'impact' number.
  select coalesce(sum(amount),0) into v_impact from public.impact_ledger
    where run_id=r.id and c.goal_unit is not null and unit=c.goal_unit;
  select coalesce(jsonb_agg(jsonb_build_object('unit',t.unit,'amount',t.amount)
      order by t.unit),'[]'::jsonb) into v_by_unit
    from (select unit,sum(amount) amount from public.impact_ledger
      where run_id=r.id group by unit order by unit limit 25) t;
  v_groups:=public.gm_group_totals(c.id,r.id);
  select coalesce(jsonb_agg(jsonb_build_object('kind','approved_task',
      'minute',t.event_minute,'mission',t.title) order by t.event_minute desc),'[]'::jsonb)
    into v_feed
  from (
    -- W5: walk this run's newest ledger rows (gm_score_recent_idx) and stop at 6. Adjustments have no
    -- submission, so they never joined here; ledger rows of a run always join its submission and mission.
    select date_trunc('minute',s.created_at) as event_minute,m.title
    from (select l.created_at,l.submission_id from public.score_ledger l
          where l.run_id=r.id and l.submission_id is not null and l.created_at<=v_now-interval '120 seconds'
          order by l.created_at desc limit 6) s
    join public.submissions sub on sub.id=s.submission_id and sub.run_id=r.id
    join public.missions m on m.id=sub.mission_id and m.campaign_id=c.id
    order by s.created_at desc
  ) t;
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'title',title,
    'impact_unit',impact_unit,'field_schema',field_schema,'verify_mode',verify_mode,
    'description',description,'repeat_mode',repeat_mode,'daily_limit',daily_limit,
    'scheduled_from',scheduled_from,'is_special',is_special,'proof_mode',proof_mode)
    order by created_at,id),'[]'::jsonb) into v_missions
    from (select id,title,impact_unit,field_schema,verify_mode,description,
      repeat_mode,daily_limit,scheduled_from,is_special,proof_mode,created_at
      from public.missions where campaign_id=c.id and is_active=true
      order by created_at,id limit 100) public_missions;
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name) order by name),'[]'::jsonb)
    into v_group_options from public.campaign_groups where campaign_id=c.id;
  return jsonb_build_object(
    'version',1,'slug',c.slug,'generated_at',v_now,
    'campaign',jsonb_build_object('name',c.name,'status',
      case when v_now>=r.ends_at or c.status='ENDED' then 'ENDED'
           when v_now<r.starts_at then 'UPCOMING' else 'RUNNING' end,
      'goal',c.goal_amount,'goal_unit',c.goal_unit,'end_at',r.ends_at),
    'totals',jsonb_build_object('participants',v_count,'points',v_points,
       'approved_reports',v_approved,'goal_impact',v_impact,'by_unit',v_by_unit),
    'groups',v_groups,'feed',v_feed,
    'config',jsonb_build_object('campaign_id',c.id,'strategy',c.strategy,
      'description',c.description,'theme_key',c.theme_key,'name_privacy',c.name_privacy,
      'run',case when v_now>=r.ends_at or c.status='ENDED' then null
        else jsonb_build_object('id',r.id,'starts_at',r.starts_at,
          'ends_at',r.ends_at,'mode',r.mode) end,
      'missions',v_missions,'group_options',v_group_options)
  );
end $function$

;
