-- R126 CANDIDATE (31.12.2026). Seven small corrections found in the city and branch rehearsals. No new table, no new permission.
-- 1. gm_enroll: a campaign without a competition between groups ("together", or each person for themselves) may still have groups
--    (the schools of a city). Joining with a group was refused there, so nobody could join. Now the group is kept, and is optional.
-- 2. missions / campaign_groups: created_at defaults to clock_timestamp(). All rows of one new campaign got the same moment, so their
--    order (created_at, id) was random. Rows that exist keep what they have.
-- 3. gm_public_snapshot_payload_v2: campaign.results_certified, true once the organiser certified the results and no points changed since.
--    The public page and the big screen then stop saying "provisional". No personal data.
-- 4. gm_update_campaign_s39: a running campaign may ADD groups (still up to 40). Removing one stays impossible.
-- 5. gm_participant_progress: the person's own group, so a phone learns that the organiser moved them.
-- 6. gm_s45_team_dashboard: the name of the guide's group and the kind of organisation, for the guide's own screen.
-- 7. gm_r78_my_tickets: the prizes this person won, for this person only (their own key is checked first, as before).
-- After it: deploy snapshot-publisher and campaign-api. In either order nothing breaks. To undo: the reverse replacements.
BEGIN;
ALTER TABLE public.missions ALTER COLUMN created_at SET DEFAULT clock_timestamp();
ALTER TABLE public.campaign_groups ALTER COLUMN created_at SET DEFAULT clock_timestamp();
CREATE FUNCTION public.gm_r126_certified(p_campaign uuid,p_run uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS
 $f$ SELECT coalesce((SELECT NOT EXISTS(SELECT 1 FROM public.score_ledger l WHERE l.campaign_id=p_campaign AND l.run_id=p_run AND l.created_at>k.approved_at)
   AND k.approved_at>(SELECT r.ends_at FROM public.campaign_runs r WHERE r.id=p_run AND r.campaign_id=p_campaign)
   FROM public.gm_r21_result_certificates k WHERE k.campaign_id=p_campaign ORDER BY k.version DESC LIMIT 1),false) $f$;
REVOKE ALL ON FUNCTION public.gm_r126_certified(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r126_certified(uuid,uuid) TO service_role;
CREATE FUNCTION public.gm_r126_wins(p_campaign uuid,p_run uuid,p_profile uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS
 $f$ SELECT coalesce(jsonb_agg(jsonb_build_object('prize',left(a.v->>'prize',200),'day',a.day) ORDER BY a.day NULLS LAST),'[]') FROM (
   SELECT e.value v,d.campaign_day AS day FROM public.gm_r29_daily_results d CROSS JOIN LATERAL jsonb_array_elements(d.awards) e WHERE d.campaign_id=p_campaign AND d.run_id=p_run
   UNION ALL SELECT e.value,NULL::date FROM public.gm_r36_final_results f CROSS JOIN LATERAL jsonb_array_elements(f.awards) e WHERE f.campaign_id=p_campaign AND f.run_id=p_run) a
  WHERE a.v->>'state'='AWARDED' AND (EXISTS(SELECT 1 FROM public.gm_daily_surprise_claims c WHERE c.id::text=a.v->>'winning_claim_id' AND c.run_id=p_run AND c.profile_id=p_profile)
   OR EXISTS(SELECT 1 FROM public.reward_ledger l WHERE l.id::text=a.v->>'winning_reward_id' AND l.run_id=p_run AND l.profile_id=p_profile)
   OR EXISTS(SELECT 1 FROM public.gm_r78_ticket_grants t WHERE t.id::text=a.v->>'winning_reward_id' AND t.run_id=p_run AND t.profile_id=p_profile)) $f$;
REVOKE ALL ON FUNCTION public.gm_r126_wins(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r126_wins(uuid,uuid,uuid) TO service_role;
DO $g$
DECLARE x record; f regprocedure; d text;
BEGIN
 FOR x IN SELECT * FROM (VALUES
  ('public.gm_enroll(uuid,uuid,text,uuid,text)', $a$ if v_cam.strategy='together' and p_group is not null then raise exception 'Group is not enabled' using errcode='23514';end if;$a$, ''),
  ('public.gm_public_snapshot_payload_v2(uuid)', $a$jsonb_build_object('daily_challenge',v_challenge,$a$, $b$jsonb_build_object('results_certified',public.gm_r126_certified(c.id,r.id),'daily_challenge',v_challenge,$b$),
  ('public.gm_update_campaign_s39(uuid,uuid,integer,jsonb)', $a$IF c.status<>'DRAFT' THEN RAISE EXCEPTION 'Campaign groups locked' USING errcode='P2301';END IF;$a$, $b$IF (SELECT count(*) FROM public.campaign_groups WHERE campaign_id=c.id)>=40 AND c.status<>'DRAFT' THEN RAISE EXCEPTION 'Campaign groups full' USING errcode='P2301';END IF;$b$),
  ('public.gm_participant_progress(uuid,uuid,text)', $a$select jsonb_build_object(
  'score',$a$, $b$select jsonb_build_object('group_id',(select pp.group_id from public.participant_profiles pp where pp.id=p_profile),
  'score',$b$),
  ('public.gm_s45_team_dashboard(uuid,uuid)', $a$'group_id',g,$a$, $b$'group_id',g,'group_name',(SELECT cg.name FROM public.campaign_groups cg WHERE cg.id=g AND cg.campaign_id=c.id),'org_kind',c.org_kind,$b$),
  ('public.gm_r78_my_tickets(uuid,uuid,uuid,text)', $a$'counts_in_final',v_final,$a$, $b$'counts_in_final',v_final,'wins',public.gm_r126_wins(p_campaign,p_run,p_profile),$b$)) v(sig,was,now_)
 LOOP
  f:=to_regprocedure(x.sig);
  IF f IS NULL THEN RAISE EXCEPTION 'R126_VERSION_DRIFT: % is missing',x.sig USING errcode='55000'; END IF;
  d:=pg_get_functiondef(f);
  IF (length(d)-length(replace(d,x.was,'')))/length(x.was)<>1 THEN RAISE EXCEPTION 'R126_VERSION_DRIFT: %',x.sig USING errcode='55000'; END IF;
  EXECUTE replace(d,x.was,x.now_);
 END LOOP;
END $g$;
COMMIT;
