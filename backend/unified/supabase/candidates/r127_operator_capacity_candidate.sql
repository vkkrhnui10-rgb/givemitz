-- R127 CANDIDATE (31.12.2026). A city or a network with more than 350 people: an operator (second factor, checked by the route) sets the
-- number of places of one campaign that already runs with a package, after agreeing with the customer. Written in the operators' log.
-- Changes one number of one run. No price, no dates, no new table. To undo: DROP FUNCTION (runs keep the number they got).
BEGIN;
CREATE FUNCTION public.gm_r127_set_capacity(p_actor uuid,p_campaign uuid,p_limit integer,p_reason text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $f$
DECLARE r public.campaign_runs%ROWTYPE; people integer;
BEGIN
 PERFORM public.gm_s46_operator(p_actor);
 IF p_campaign IS NULL OR p_limit IS NULL OR p_limit NOT BETWEEN 80 AND 20000 OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 5 AND 300 THEN RAISE EXCEPTION 'Invalid capacity' USING errcode='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('givemitz:campaign:'||p_campaign::text,16016));
 SELECT * INTO r FROM public.campaign_runs WHERE campaign_id=p_campaign ORDER BY created_at DESC,id DESC LIMIT 1 FOR UPDATE;
 IF NOT FOUND OR r.mode<>'LIVE' OR r.status<>'ACTIVE' OR r.ends_at<=clock_timestamp() THEN RAISE EXCEPTION 'Capacity unavailable' USING errcode='23514'; END IF;
 people:=public.gm_r111_people(r.id);
 IF p_limit<people THEN RAISE EXCEPTION 'Capacity below participants' USING errcode='23514'; END IF;
 IF r.participant_limit IS DISTINCT FROM p_limit THEN
  UPDATE public.campaign_runs SET participant_limit=p_limit WHERE id=r.id;
  INSERT INTO public.gm_operator_audit(actor_id,action,metadata) VALUES(p_actor,'campaign.capacity',jsonb_build_object('campaign_id',p_campaign,'run_id',r.id,'from',r.participant_limit,'to',p_limit,'reason',btrim(p_reason)));
 END IF;
 RETURN jsonb_build_object('run_id',r.id,'participant_limit',p_limit,'participants',people);
END $f$;
REVOKE ALL ON FUNCTION public.gm_r127_set_capacity(uuid,uuid,integer,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r127_set_capacity(uuid,uuid,integer,text) TO service_role;
COMMIT;
