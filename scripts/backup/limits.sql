-- How close the free Supabase plan is to its limits. Read only. One row per limit that passed the warning line (:warn percent); no rows = fine.
-- Calls are an ESTIMATE (docs/COST_MODEL_HE.md): the clock 43,200 a month, 12,200 for a campaign with 80 people, and a quiz player 2 per question + 5.
WITH calls AS (SELECT 43200
  +coalesce((SELECT sum(12200*least(n,2000)/80.0) FROM (SELECT count(*) n FROM public.participations p JOIN public.campaign_runs r ON r.id=p.run_id
     WHERE r.starts_at<now() AND r.ends_at>now()-interval '30 days' GROUP BY r.id) x),0)
  +coalesce((SELECT sum((SELECT count(*) FROM public.gm_r72_players p WHERE p.run_id=q.id)*(2*jsonb_array_length(q.questions)+5)) FROM public.gm_r72_runs q
     WHERE q.created_at>now()-interval '30 days'),0) AS n),
 live AS (SELECT q.id,q.created_at a,q.state_at b,(SELECT count(*) FROM public.gm_r72_players p WHERE p.run_id=q.id AND NOT p.removed)+2 n
   FROM public.gm_r72_runs q WHERE q.created_at>now()-interval '26 hours' AND NOT q.practice),
 peak AS (SELECT coalesce(max(s),0) n FROM (SELECT (SELECT sum(y.n) FROM live y WHERE y.a<=x.a AND y.b>=x.a) s FROM live x) z),
 l(what,pct) AS (SELECT 'database size (500MB)',pg_database_size(current_database())*100.0/(500*1024*1024)
  UNION ALL SELECT 'server calls this month (500,000, estimate)',n*100.0/500000 FROM calls
  UNION ALL SELECT 'people in live quizzes at once (200)',n*100.0/200 FROM peak)
SELECT what||': '||round(pct)||'%' FROM l WHERE pct>=:warn ORDER BY pct DESC;
