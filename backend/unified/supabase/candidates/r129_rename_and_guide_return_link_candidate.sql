-- R129 CANDIDATE (31.12.2026). Two small gaps from the check of all features. No new table.
-- 1. gm_r129_rename: the owner, or a manager of participants, corrects a participant's name. Points, group and codes stay. The old name also
--    leaves the live quiz (list of players and the saved public view), because a name is often corrected for being unfit. Audited without either name.
-- 2. gm_r63_scope: a guide who approves reports in one group may also make the personal way back (entry card) for people of that group only.
--    Until now this needed the extra "teacher" row, so a branch or tribe guide had to send people to the organiser. Class codes use the same
--    need, for the same group. Everything else a guide may do stays as it was.
-- After it: deploy campaign-api. To undo: DROP FUNCTION public.gm_r129_rename and the reverse replacement.
BEGIN;
CREATE FUNCTION public.gm_r129_rename(p_actor uuid,p_campaign uuid,p_profile uuid,p_name text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $f$
DECLARE nm text:=btrim(regexp_replace(coalesce(p_name,''),'\s+',' ','g')); old text; org uuid;
BEGIN
 PERFORM public.gm_r63_scope(p_actor,p_campaign,'manage');
 IF char_length(nm) NOT BETWEEN 1 AND 50 THEN RAISE EXCEPTION 'Invalid alias' USING errcode='22023'; END IF;
 SELECT alias INTO old FROM public.participant_profiles WHERE id=p_profile AND campaign_id=p_campaign AND archived_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Student unavailable' USING errcode='42501'; END IF;
 IF old<>nm THEN
  UPDATE public.participant_profiles SET alias=nm WHERE id=p_profile;
  UPDATE public.gm_r72_runs r SET public_view=public.gm_r100_scrub_name(r.public_view-'host',old,nm)||CASE WHEN r.public_view?'host' THEN jsonb_build_object('host',r.public_view->'host') ELSE '{}'::jsonb END
   WHERE r.campaign_id=p_campaign AND r.public_view IS NOT NULL AND strpos(r.public_view::text,to_jsonb(old)::text)>0
    AND EXISTS(SELECT 1 FROM public.gm_r72_players q WHERE q.run_id=r.id AND q.profile_id=p_profile AND q.name=old)
    AND NOT EXISTS(SELECT 1 FROM public.gm_r72_players q WHERE q.run_id=r.id AND q.profile_id<>p_profile AND q.name=old);
  UPDATE public.gm_r72_players SET name=nm WHERE profile_id=p_profile AND name=old;
  SELECT organization_id INTO org FROM public.campaigns WHERE id=p_campaign;
  INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata) VALUES(org,p_campaign,p_actor,'participant.renamed',p_profile,'{}'::jsonb);
  UPDATE public.gm_public_snapshot_jobs SET next_due_at=clock_timestamp(),published_at=NULL,updated_at=clock_timestamp() WHERE campaign_id=p_campaign;
 END IF;
 RETURN jsonb_build_object('profile_id',p_profile,'alias',nm,'unchanged',old=nm);
END $f$;
REVOKE ALL ON FUNCTION public.gm_r129_rename(uuid,uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r129_rename(uuid,uuid,uuid,text) TO service_role;
DO $g$
DECLARE f regprocedure:=to_regprocedure('public.gm_r63_scope(uuid,uuid,text)'); d text;
 was text:=$a$ IF p_need IN ('read','cards') AND NOT (manage OR t.user_id IS NOT NULL) THEN$a$;
 now_ text:=$b$ IF p_need IN ('read','cards') AND NOT (manage OR t.user_id IS NOT NULL OR (p_need='cards' AND s.role='guide' AND s.group_id IS NOT NULL AND 'review'=ANY(s.permissions))) THEN$b$;
BEGIN
 IF f IS NULL THEN RAISE EXCEPTION 'R129_VERSION_DRIFT: gm_r63_scope is missing' USING errcode='55000'; END IF;
 d:=pg_get_functiondef(f);
 IF (length(d)-length(replace(d,was,'')))/length(was)<>1 THEN RAISE EXCEPTION 'R129_VERSION_DRIFT: gm_r63_scope' USING errcode='55000'; END IF;
 EXECUTE replace(d,was,now_);
END $g$;
COMMIT;
