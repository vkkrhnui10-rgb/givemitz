-- R123 CANDIDATE (31.12.2026). NOT APPLIED. The live quiz and the daily catch showed a participant's name to everybody, whatever the
-- campaign's name privacy says. Now they follow it like the public board and the wheel (R115): full / first letter / no name.
-- In a quiz with hidden names each player is a number. Two functions keep their signature and grants; one small helper is new.
-- Quizzes that already took place are not rewritten. Guard = md5 without comments and whitespace, as R105-R115.
BEGIN;
DO $g$ BEGIN
 IF (SELECT md5(regexp_replace(regexp_replace(prosrc,'--[^\n]*','','g'),'\s+','','g')) FROM pg_proc WHERE oid=to_regprocedure('public.gm_r71_catch_state(uuid,uuid,uuid,text)')) IS DISTINCT FROM '5a576223a8a061e3f7b9c8a277dac3f1' THEN
  RAISE EXCEPTION 'R123_VERSION_DRIFT: gm_r71_catch_state' USING errcode='55000'; END IF;
 IF (SELECT md5(regexp_replace(regexp_replace(prosrc,'--[^\n]*','','g'),'\s+','','g')) FROM pg_proc WHERE oid=to_regprocedure('public.gm_r72_join(uuid,uuid,uuid,text,uuid,text)')) IS DISTINCT FROM 'de183cad5614ac8048e924cc2c5ff690' THEN
  RAISE EXCEPTION 'R123_VERSION_DRIFT: gm_r72_join' USING errcode='55000'; END IF;
END $g$;
CREATE FUNCTION public.gm_r123_shown_name(p_privacy text, p_alias text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path='' AS
 $f$ SELECT CASE p_privacy WHEN 'full' THEN p_alias WHEN 'initials' THEN left(p_alias,1)||'.' ELSE 'משתתף/ת' END $f$;
REVOKE ALL ON FUNCTION public.gm_r123_shown_name(text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r123_shown_name(text,text) TO service_role;
CREATE OR REPLACE FUNCTION public.gm_r71_catch_state(p_campaign uuid, p_run uuid, p_profile uuid, p_credential_hash text) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $f$
DECLARE c public.campaigns%ROWTYPE; k public.gm_r71_catch%ROWTYPE; s record; w public.gm_r71_catch_wins%ROWTYPE; v_phase text; v_alias text;
BEGIN
 c:=public.gm_r56_participant(p_campaign,p_run,p_profile,p_credential_hash);
 SELECT * INTO k FROM public.gm_r71_catch WHERE campaign_id=p_campaign;
 IF NOT FOUND OR NOT k.enabled OR k.box_id IS NULL OR c.status NOT IN ('FREE_ACTIVE','LIVE') THEN RETURN jsonb_build_object('phase','off'); END IF;
 SELECT * INTO s FROM public.gm_r71_schedule(p_campaign,k.start_hour,k.end_hour);
 SELECT * INTO w FROM public.gm_r71_catch_wins WHERE campaign_id=p_campaign AND day=s.day_;
 IF FOUND THEN
  SELECT public.gm_r123_shown_name(c.name_privacy,alias) INTO v_alias FROM public.participant_profiles WHERE id=w.profile_id AND archived_at IS NULL;
  v_alias:=coalesce(v_alias,'משתתף/ת');
  RETURN jsonb_build_object('phase','taken','kind',k.kind,'winner',v_alias,'you_won',w.profile_id=p_profile,'start_hour',k.start_hour,'end_hour',k.end_hour);
 END IF;
 v_phase:=CASE WHEN now()<s.starts_ THEN 'before' WHEN now()<s.opens_ THEN 'waiting' WHEN now()<s.ends_ THEN 'live' ELSE 'missed' END;
 RETURN jsonb_build_object('phase',v_phase,'kind',k.kind,'start_hour',k.start_hour,'end_hour',k.end_hour);
END $f$;
CREATE OR REPLACE FUNCTION public.gm_r72_join(p_campaign uuid, p_campaign_run uuid, p_profile uuid, p_cred text, p_run uuid, p_avatar text) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $f$
DECLARE pp public.participant_profiles%ROWTYPE; r public.gm_r72_runs%ROWTYPE; pl public.gm_r72_players%ROWTYPE; v_eff text; v_privacy text; v_name text;
BEGIN
 pp:=public.gm_r72_participant(p_campaign,p_campaign_run,p_profile,p_cred);
 IF p_avatar !~ '^[a-z]{3,8}\.[0-7]\.[0-7]$' THEN RAISE EXCEPTION 'Invalid request' USING errcode='22023'; END IF;
 SELECT * INTO r FROM public.gm_r72_runs WHERE id=p_run AND campaign_id=p_campaign;
 IF NOT FOUND THEN RAISE EXCEPTION 'Not found' USING errcode='P0002'; END IF;
 v_eff:=CASE WHEN r.state='QUESTION_OPEN' AND clock_timestamp()>=r.ends_at THEN 'QUESTION_LOCKED' ELSE r.state END;
 SELECT * INTO pl FROM public.gm_r72_players WHERE run_id=r.id AND profile_id=pp.id;
 IF FOUND THEN
  IF pl.removed THEN RAISE EXCEPTION 'Removed' USING errcode='42501'; END IF;
  UPDATE public.gm_r72_players SET avatar=p_avatar WHERE run_id=r.id AND profile_id=pp.id;
 ELSE
  IF v_eff IN ('PODIUM','COMPLETED','CANCELLED') THEN RAISE EXCEPTION 'Ended' USING errcode='23514'; END IF;
  IF r.locked THEN RAISE EXCEPTION 'Locked' USING errcode='23514'; END IF;
  IF v_eff<>'LOBBY' AND NOT coalesce((r.settings->>'lateJoin')::boolean,true) THEN RAISE EXCEPTION 'Late' USING errcode='23514'; END IF;
  IF (SELECT count(*) FROM public.gm_r72_players WHERE run_id=r.id)>=2000 THEN RAISE EXCEPTION 'Quota' USING errcode='23514'; END IF;
  -- what the room, the big screen and the host see is what the organiser chose to show; a number keeps hidden players apart
  SELECT name_privacy INTO v_privacy FROM public.campaigns WHERE id=p_campaign;
  v_name:=CASE WHEN pp.alias ~ '^מתקשר [0-9]+$' THEN pp.alias -- a phone caller (R103) is a number already
   WHEN v_privacy IN ('full','initials') THEN public.gm_r123_shown_name(v_privacy,pp.alias)
   ELSE 'שחקן '||(SELECT count(*)+1 FROM public.gm_r72_players WHERE run_id=r.id)::text END;
  INSERT INTO public.gm_r72_players(run_id,profile_id,campaign_run_id,name,avatar,team_id) VALUES(r.id,pp.id,p_campaign_run,v_name,p_avatar,pp.group_id) ON CONFLICT DO NOTHING;
 END IF;
 RETURN public.gm_r72_state_of(r, pp.id);
END $f$;
COMMIT;
