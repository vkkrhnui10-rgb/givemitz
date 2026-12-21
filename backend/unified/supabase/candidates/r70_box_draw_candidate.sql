-- R70 candidate: boxes can DRAW one reward by percent, and a box can give a raffle ticket. NOT APPLIED. Disposable PG first.
-- 2026-12-13, Claude. Needs R56. Owner's decision: raffles for participants are allowed (the R56 lock is lifted by him).
-- Rules: pick_mode 'all' (unchanged) | 'draw' (weights = whole percents, 1..99, sum 100, same order as rewards, >=2 rewards).
-- The draw runs only inside gm_r56_grant_core, on the server, once, and is stored in the grant content (open never re-draws).
-- A reward kind 'ticket' {label} gets the next number of its box (gm_r56_boxes.tickets_issued). The draw uses extensions.gen_random_bytes with rejection sampling, like gm_raffle_pick_entry (finish 3, L14).
-- Client JSON key is `mode` (maps to pick_mode). Also needs surprise-boxes.mjs to pass `mode`/`weights` through (see HANDOFF).
BEGIN;
DO $guard$ BEGIN
 IF to_regclass('public.gm_r56_boxes') IS NULL THEN RAISE EXCEPTION 'R70_VERSION_DRIFT: R56 missing' USING errcode='55000'; END IF;
 IF to_regprocedure('public.gm_r56_grant_core(uuid,uuid,uuid,text,uuid,uuid)') IS NULL OR to_regprocedure('public.gm_r56_validate(uuid,jsonb)') IS NULL
  OR to_regprocedure('public.gm_r56_box_save(uuid,uuid,uuid,integer,jsonb)') IS NULL THEN RAISE EXCEPTION 'R70_VERSION_DRIFT: R56 functions missing' USING errcode='55000'; END IF;
 IF position('Random rewards are locked' IN pg_get_functiondef('public.gm_r56_validate(uuid,jsonb)'::regprocedure))=0 THEN
  RAISE EXCEPTION 'R70_VERSION_DRIFT: validate is not the R56 version' USING errcode='55000'; END IF;
END $guard$;
ALTER TABLE public.gm_r56_boxes DROP CONSTRAINT IF EXISTS gm_r56_boxes_pick_mode_check;
ALTER TABLE public.gm_r56_boxes ADD CONSTRAINT gm_r56_boxes_pick_mode_check CHECK(pick_mode IN ('all','draw'));
ALTER TABLE public.gm_r56_boxes ADD COLUMN weights jsonb, ADD COLUMN tickets_issued integer NOT NULL DEFAULT 0 CHECK(tickets_issued>=0);
ALTER TABLE public.gm_r56_boxes ADD CONSTRAINT gm_r56_boxes_weights_check CHECK((pick_mode='all' AND weights IS NULL) OR (pick_mode='draw' AND jsonb_typeof(weights)='array'));

CREATE OR REPLACE FUNCTION public.gm_r56_validate(p_campaign uuid, p_input jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $f$
DECLARE v_draw boolean:=false; w jsonb; v_sum integer:=0; r jsonb; k text; out_ jsonb:='[]'; seen text[]:='{}'; t jsonb; tk text; n bigint; lo bigint;
BEGIN
 IF jsonb_typeof(p_input) IS DISTINCT FROM 'object' OR octet_length(p_input::text)>6000 THEN RAISE EXCEPTION 'Invalid box' USING errcode='22023'; END IF;
 IF p_input ? 'mode' AND p_input->>'mode' NOT IN ('all','draw') THEN RAISE EXCEPTION 'Invalid box' USING errcode='22023'; END IF;
 -- A1: R56's own key stays locked as before (a draw is asked for only with the R70 key `mode`='draw' and its weights)
 IF p_input ? 'pick_mode' AND p_input->>'pick_mode' IS DISTINCT FROM 'all' THEN RAISE EXCEPTION 'Random rewards are locked' USING errcode='P2302'; END IF;
 v_draw:=coalesce(p_input->>'mode','all')='draw';
 IF NOT coalesce(p_input->>'design' IN ('gift','treasure','gold','parcel','trophy','hanukkah','festive','brand'),false)
  OR NOT public.gm_r56_safe_text(p_input->>'title',1,40,false)
  OR NOT (coalesce(p_input->>'teaser','')='' OR public.gm_r56_safe_text(p_input->>'teaser',1,120,false))
  OR jsonb_typeof(p_input->'rewards') IS DISTINCT FROM 'array' OR jsonb_array_length(p_input->'rewards') NOT BETWEEN 1 AND 8
  OR jsonb_typeof(p_input->'trigger') IS DISTINCT FROM 'object'
  OR (p_input ? 'active' AND jsonb_typeof(p_input->'active')<>'boolean')
  OR (p_input->'prize_stock' IS NOT NULL AND p_input->'prize_stock'<>'null'::jsonb AND (jsonb_typeof(p_input->'prize_stock')<>'number' OR (p_input->>'prize_stock') !~ '^[0-9]{1,6}$' OR (p_input->>'prize_stock')::integer>100000))
  OR (p_input->'max_grants' IS NOT NULL AND p_input->'max_grants'<>'null'::jsonb AND (jsonb_typeof(p_input->'max_grants')<>'number' OR (p_input->>'max_grants') !~ '^[0-9]{1,6}$' OR (p_input->>'max_grants')::integer NOT BETWEEN 1 AND 100000)) THEN
  RAISE EXCEPTION 'Invalid box' USING errcode='22023'; END IF;
 FOR r IN SELECT value FROM jsonb_array_elements(p_input->'rewards') LOOP
  IF jsonb_typeof(r)<>'object' THEN RAISE EXCEPTION 'Invalid box' USING errcode='22023'; END IF;
  k:=r->>'kind';
  IF k='group_points' THEN RAISE EXCEPTION 'Group-only points are locked' USING errcode='P2302'; END IF;
  IF k IS NULL OR (k=ANY(seen) AND NOT v_draw) THEN RAISE EXCEPTION 'Invalid box' USING errcode='22023'; END IF;
  seen:=seen||k;
  IF k='points' AND jsonb_typeof(r->'amount')='number' AND (r->>'amount') ~ '^[0-9]{1,4}$' AND (r->>'amount')::integer BETWEEN 1 AND 5000 THEN
   out_:=out_||jsonb_build_array(jsonb_build_object('kind',k,'amount',(r->>'amount')::integer));
  ELSIF k='prize' AND public.gm_r56_safe_text(r->>'name',1,60,false) THEN
   out_:=out_||jsonb_build_array(jsonb_build_object('kind',k,'name',r->>'name'));
  ELSIF k='code' AND public.gm_r56_safe_text(r->>'label',1,40,false) THEN
   out_:=out_||jsonb_build_array(jsonb_build_object('kind',k,'label',r->>'label'));
  ELSIF k IN ('text','greeting') AND public.gm_r56_safe_text(r->>'text',1,300,true) THEN
   out_:=out_||jsonb_build_array(jsonb_build_object('kind',k,'text',r->>'text'));
  ELSIF k='badge' AND public.gm_r56_safe_text(r->>'name',1,24,false) AND public.gm_r56_safe_text(r->>'icon',1,8,false) THEN
   out_:=out_||jsonb_build_array(jsonb_build_object('kind',k,'name',r->>'name','icon',r->>'icon'));
  ELSIF k='content' AND public.gm_r56_safe_text(r->>'title',1,60,false) AND public.gm_r56_safe_text(r->>'body',1,600,true) THEN
   out_:=out_||jsonb_build_array(jsonb_build_object('kind',k,'title',r->>'title','body',r->>'body'));
  ELSIF k='ticket' AND public.gm_r56_safe_text(r->>'label',1,40,false) THEN
   out_:=out_||jsonb_build_array(jsonb_build_object('kind',k,'label',r->>'label'));
  ELSIF k='unlock_mission' AND (r->>'mission_id') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
   AND EXISTS(SELECT 1 FROM public.missions m WHERE m.id=(r->>'mission_id')::uuid AND m.campaign_id=p_campaign AND m.is_active) THEN
   out_:=out_||jsonb_build_array(jsonb_build_object('kind',k,'mission_id',lower(r->>'mission_id')));
  -- A1 (FINISH_REPORT): R56's raffle_ticket kind stays a legal lock ("locked", P2302), not "invalid": the R70 kind is 'ticket'
  ELSIF k='raffle_ticket' THEN RAISE EXCEPTION 'Random rewards are locked' USING errcode='P2302';
  ELSE RAISE EXCEPTION 'Invalid box' USING errcode='22023'; END IF;
 END LOOP;
 IF v_draw THEN
  IF jsonb_array_length(out_)<2 OR jsonb_typeof(p_input->'weights') IS DISTINCT FROM 'array' OR jsonb_array_length(p_input->'weights')<>jsonb_array_length(out_) THEN
   RAISE EXCEPTION 'Invalid box' USING errcode='22023'; END IF;
  FOR w IN SELECT value FROM jsonb_array_elements(p_input->'weights') LOOP
   IF jsonb_typeof(w)<>'number' OR (w#>>'{}') !~ '^[0-9]{1,2}$' OR (w#>>'{}')::integer NOT BETWEEN 1 AND 99 THEN RAISE EXCEPTION 'Invalid box' USING errcode='22023'; END IF;
   v_sum:=v_sum+(w#>>'{}')::integer;
  END LOOP;
  IF v_sum<>100 THEN RAISE EXCEPTION 'Invalid box' USING errcode='22023'; END IF;
 END IF;
 t:=p_input->'trigger'; tk:=t->>'kind';
 IF tk IS NULL OR tk NOT IN ('manual','level','points','approved_reports','special_mission','missions_completed','personal_goal','group_goal','streak','campaign_points') THEN
  RAISE EXCEPTION 'Invalid box' USING errcode='22023'; END IF;
 IF tk IN ('level','points','approved_reports','missions_completed','group_goal','streak','campaign_points') THEN
  IF jsonb_typeof(t->'value')<>'number' OR (t->>'value') !~ '^[0-9]{1,11}$' THEN RAISE EXCEPTION 'Invalid box' USING errcode='22023'; END IF;
  n:=CASE tk WHEN 'level' THEN 7 WHEN 'approved_reports' THEN 100000 WHEN 'missions_completed' THEN 1000 WHEN 'streak' THEN 60 ELSE 1000000000 END;
  lo:=CASE tk WHEN 'streak' THEN 2 ELSE 1 END;
  IF (t->>'value')::bigint<lo OR (t->>'value')::bigint>n THEN RAISE EXCEPTION 'Invalid box' USING errcode='22023'; END IF;
 END IF;
 IF tk='special_mission' AND NOT ((t->>'mission_id') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
   AND EXISTS(SELECT 1 FROM public.missions m WHERE m.id=(t->>'mission_id')::uuid AND m.campaign_id=p_campaign)) THEN
  RAISE EXCEPTION 'Invalid box' USING errcode='22023'; END IF;
 IF NOT ('prize'=ANY(seen)) AND p_input->'prize_stock' IS NOT NULL AND p_input->'prize_stock'<>'null'::jsonb THEN RAISE EXCEPTION 'Invalid box' USING errcode='22023'; END IF;
 RETURN out_;
END $f$;
CREATE OR REPLACE FUNCTION public.gm_r56_box_json(b public.gm_r56_boxes, p_full boolean) RETURNS jsonb
LANGUAGE sql STABLE SET search_path='' AS $f$
 SELECT jsonb_build_object('id',b.id,'version',b.version,'design',b.design,'title',b.title,'teaser',b.teaser,
  'mode',b.pick_mode,'weights',b.weights,
  'rewards',CASE WHEN p_full THEN b.rewards ELSE (SELECT coalesce(jsonb_agg(jsonb_build_object('kind',x->>'kind')),'[]') FROM jsonb_array_elements(b.rewards) x) END,
  'trigger',jsonb_strip_nulls(jsonb_build_object('kind',b.trigger_kind,'value',b.trigger_value,'mission_id',b.trigger_mission)),
  'prize_stock',b.prize_stock,'prize_reserved',b.prize_reserved,'max_grants',b.max_grants,'granted_count',b.granted_count,
  'opened_count',(SELECT count(*) FROM public.gm_r56_box_grants g WHERE g.box_id=b.id AND g.state='OPENED'),
  'codes_total',(SELECT count(*) FROM public.gm_r56_box_codes k WHERE k.box_id=b.id),
  'codes_left',(SELECT count(*) FROM public.gm_r56_box_codes k WHERE k.box_id=b.id AND k.grant_id IS NULL),
  'active',b.active,'created_at',b.created_at,'updated_at',b.updated_at)
$f$;
CREATE OR REPLACE FUNCTION public.gm_r56_box_save(p_owner uuid, p_campaign uuid, p_box uuid, p_version integer, p_input jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $f$
DECLARE c public.campaigns%ROWTYPE; b public.gm_r56_boxes%ROWTYPE; rw jsonb; t jsonb; v_stock integer; v_max integer; v_active boolean; v_mission uuid; r jsonb; v_tm uuid; v_tv bigint;
BEGIN
 PERFORM public.gm_r56_actor_scope(p_owner,p_campaign,'manage');
 SELECT * INTO c FROM public.campaigns WHERE id=p_campaign FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 IF c.status NOT IN ('DRAFT','FREE_ACTIVE','LIVE') THEN RAISE EXCEPTION 'Campaign settings are read-only' USING errcode='23514'; END IF;
 rw:=public.gm_r56_validate(p_campaign,p_input);
 t:=p_input->'trigger';
 v_stock:=CASE WHEN p_input->'prize_stock' IS NULL OR p_input->'prize_stock'='null'::jsonb THEN NULL ELSE (p_input->>'prize_stock')::integer END;
 v_max:=CASE WHEN p_input->'max_grants' IS NULL OR p_input->'max_grants'='null'::jsonb THEN NULL ELSE (p_input->>'max_grants')::integer END;
 v_active:=coalesce((p_input->>'active')::boolean,true);
 v_tm:=CASE WHEN t->>'kind'='special_mission' THEN (t->>'mission_id')::uuid END;
 v_tv:=CASE WHEN t->>'kind' IN ('level','points','approved_reports','missions_completed','group_goal','streak','campaign_points') THEN (t->>'value')::bigint END;
 IF p_box IS NULL THEN
  IF (SELECT count(*) FROM public.gm_r56_boxes WHERE campaign_id=p_campaign)>=30 THEN RAISE EXCEPTION 'Too many boxes' USING errcode='22023'; END IF;
  INSERT INTO public.gm_r56_boxes(campaign_id,design,title,teaser,rewards,pick_mode,weights,trigger_kind,trigger_value,trigger_mission,prize_stock,max_grants,active,created_by)
   VALUES(p_campaign,p_input->>'design',p_input->>'title',coalesce(p_input->>'teaser',''),rw,coalesce(p_input->>'mode','all'),CASE WHEN p_input->>'mode'='draw' THEN p_input->'weights' END,t->>'kind',v_tv,
    v_tm,v_stock,v_max,v_active,p_owner) RETURNING * INTO b;
 ELSE
  SELECT * INTO b FROM public.gm_r56_boxes WHERE id=p_box AND campaign_id=p_campaign FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
  IF p_version IS NULL OR b.version<>p_version THEN RAISE EXCEPTION 'Version conflict' USING errcode='23505'; END IF;
  IF (v_stock IS NOT NULL AND v_stock<b.prize_reserved) OR (v_max IS NOT NULL AND v_max<b.granted_count) THEN RAISE EXCEPTION 'Limit below what was already given' USING errcode='23514'; END IF;
  IF b.design=p_input->>'design' AND b.title=p_input->>'title' AND b.teaser=coalesce(p_input->>'teaser','') AND b.rewards=rw AND b.pick_mode=coalesce(p_input->>'mode','all') AND b.weights IS NOT DISTINCT FROM (CASE WHEN p_input->>'mode'='draw' THEN p_input->'weights' END) AND b.trigger_kind=t->>'kind'
   AND b.trigger_value IS NOT DISTINCT FROM v_tv AND b.trigger_mission IS NOT DISTINCT FROM v_tm
   AND b.prize_stock IS NOT DISTINCT FROM v_stock AND b.max_grants IS NOT DISTINCT FROM v_max AND b.active=v_active THEN
   RETURN jsonb_build_object('box',public.gm_r56_box_json(b,true),'changed',false); END IF;
  UPDATE public.gm_r56_boxes SET design=p_input->>'design',title=p_input->>'title',teaser=coalesce(p_input->>'teaser',''),rewards=rw,pick_mode=coalesce(p_input->>'mode','all'),weights=CASE WHEN p_input->>'mode'='draw' THEN p_input->'weights' END,trigger_kind=t->>'kind',
   trigger_value=v_tv,trigger_mission=v_tm,
   prize_stock=v_stock,max_grants=v_max,active=v_active,version=version+1,updated_at=clock_timestamp() WHERE id=b.id RETURNING * INTO b;
 END IF;
 -- A campaign-wide or group goal box: running totals start now (see the totals contract), and a threshold that is already reached
 -- (box added or changed mid-run) is recorded now.
 IF b.trigger_kind IN ('campaign_points','group_goal') THEN PERFORM public.gm_r56_totals_prepare(p_campaign); END IF;
 -- A box that unlocks a task hides that task from everyone else (owner intent; audited).
 FOR r IN SELECT value FROM jsonb_array_elements(rw) WHERE value->>'kind'='unlock_mission' LOOP
  v_mission:=(r->>'mission_id')::uuid;
  INSERT INTO public.gm_r56_hidden_missions(mission_id,campaign_id) VALUES(v_mission,p_campaign) ON CONFLICT DO NOTHING;
  IF FOUND THEN
   INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata) VALUES(c.organization_id,c.id,p_owner,'box.mission_hidden',v_mission,jsonb_build_object('hidden',true));
   UPDATE public.gm_public_snapshot_jobs SET next_due_at='-infinity'::timestamptz,config_hash=NULL,published_at=NULL,updated_at=clock_timestamp() WHERE campaign_id=c.id;
  END IF;
 END LOOP;
 INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata)
  VALUES(c.organization_id,c.id,p_owner,'box.saved',b.id,jsonb_build_object('version',b.version,'design',b.design,'trigger',b.trigger_kind,'active',b.active,'rewards',(SELECT jsonb_agg(x->>'kind') FROM jsonb_array_elements(rw) x)));
 RETURN jsonb_build_object('box',public.gm_r56_box_json(b,true),'changed',true);
END $f$;
CREATE OR REPLACE FUNCTION public.gm_r56_grant_core(p_box uuid, p_run uuid, p_profile uuid, p_source text, p_actor uuid, p_request uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $f$
DECLARE b public.gm_r56_boxes%ROWTYPE; c public.campaigns%ROWTYPE; v_owner uuid; v_alias text; v_id uuid:=gen_random_uuid(); v_code public.gm_r56_box_codes%ROWTYPE;
 r jsonb; rw_ jsonb; v_ticket integer; v_x numeric; v_acc numeric:=0; v_tot numeric:=0; v_pick integer:=-1; v_i integer:=0; v_e bytea; v_lim numeric; v_k integer; v_drawn text; content_ jsonb:='[]'; v_points integer:=0; v_prize text; v_mission uuid; v_title text;
BEGIN
 IF p_source NOT IN ('auto','manual') THEN RAISE EXCEPTION 'Invalid grant' USING errcode='22023'; END IF;
 SELECT pp.alias INTO v_alias FROM public.participant_profiles pp JOIN public.participations pa ON pa.profile_id=pp.id AND pa.run_id=p_run
  WHERE pp.id=p_profile AND pp.archived_at IS NULL FOR UPDATE OF pp;
 IF NOT FOUND THEN RAISE EXCEPTION 'Profile not in this run' USING errcode='42501'; END IF;
 SELECT * INTO b FROM public.gm_r56_boxes WHERE id=p_box FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Box unavailable' USING errcode='42501'; END IF;
 SELECT * INTO c FROM public.campaigns WHERE id=b.campaign_id;
 IF NOT EXISTS(SELECT 1 FROM public.campaign_runs WHERE id=p_run AND campaign_id=b.campaign_id) THEN RAISE EXCEPTION 'Box unavailable' USING errcode='42501'; END IF;
 SELECT o.owner_id INTO v_owner FROM public.organizations o WHERE o.id=c.organization_id;
 IF p_source='auto' AND EXISTS(SELECT 1 FROM public.gm_r56_box_grants g WHERE g.box_id=b.id AND g.run_id=p_run AND g.profile_id=p_profile AND g.source='auto') THEN RETURN NULL; END IF;
 IF NOT b.active OR (b.max_grants IS NOT NULL AND b.granted_count>=b.max_grants) THEN
  IF p_source='auto' THEN RETURN NULL; END IF;
  RAISE EXCEPTION 'Box not available now' USING errcode='P2601';
 END IF;
 rw_:=b.rewards;
 IF b.pick_mode='draw' THEN
  -- One reward by its percent, drawn on the server now and stored in the grant (never re-drawn). A prize with no stock left and a
  -- code with none left are skipped; the other percents keep their ratio. Nothing eligible: the box is not available.
  FOR r IN SELECT value FROM jsonb_array_elements(b.rewards) LOOP
   IF NOT ((r->>'kind'='prize' AND b.prize_stock IS NOT NULL AND b.prize_reserved>=b.prize_stock)
    OR (r->>'kind'='code' AND NOT EXISTS(SELECT 1 FROM public.gm_r56_box_codes WHERE box_id=b.id AND grant_id IS NULL))) THEN
    v_tot:=v_tot+(b.weights->>v_i)::numeric; END IF;
   v_i:=v_i+1;
  END LOOP;
  IF v_tot=0 THEN IF p_source='auto' THEN RETURN NULL; END IF; RAISE EXCEPTION 'Box not available now' USING errcode='P2601'; END IF;
  -- L14 (finish 3): a whole number in [0, v_tot) from the CSPRNG, unbiased (rejection sampling), like gm_raffle_pick_entry
  v_lim:=floor(18446744073709551616::numeric/v_tot)*v_tot;
  LOOP v_e:=extensions.gen_random_bytes(8); v_x:=0; FOR v_k IN 0..7 LOOP v_x:=v_x*256+get_byte(v_e,v_k); END LOOP; EXIT WHEN v_x<v_lim; END LOOP;
  v_x:=mod(v_x,v_tot); v_i:=0;
  FOR r IN SELECT value FROM jsonb_array_elements(b.rewards) LOOP
   IF NOT ((r->>'kind'='prize' AND b.prize_stock IS NOT NULL AND b.prize_reserved>=b.prize_stock)
    OR (r->>'kind'='code' AND NOT EXISTS(SELECT 1 FROM public.gm_r56_box_codes WHERE box_id=b.id AND grant_id IS NULL))) THEN
    v_acc:=v_acc+(b.weights->>v_i)::numeric;
    IF v_pick<0 AND v_x<v_acc THEN v_pick:=v_i; END IF;
   END IF;
   v_i:=v_i+1;
  END LOOP;
  IF v_pick<0 THEN v_pick:=jsonb_array_length(b.rewards)-1; END IF;
  rw_:=jsonb_build_array(b.rewards->v_pick); v_drawn:=b.rewards->v_pick->>'kind';
 ELSIF b.prize_stock IS NOT NULL AND b.prize_reserved>=b.prize_stock AND b.rewards @> '[{"kind":"prize"}]' THEN
  IF p_source='auto' THEN RETURN NULL; END IF;
  RAISE EXCEPTION 'Box not available now' USING errcode='P2601';
 END IF;
 IF rw_ @> '[{"kind":"code"}]' THEN
  SELECT * INTO v_code FROM public.gm_r56_box_codes WHERE box_id=b.id AND grant_id IS NULL ORDER BY created_at,id LIMIT 1 FOR UPDATE SKIP LOCKED;
  IF NOT FOUND THEN IF p_source='auto' THEN RETURN NULL; END IF; RAISE EXCEPTION 'Box not available now' USING errcode='P2601'; END IF;
 END IF;
 FOR r IN SELECT value FROM jsonb_array_elements(rw_) LOOP
  CASE r->>'kind'
   WHEN 'points' THEN v_points:=(r->>'amount')::integer; content_:=content_||jsonb_build_array(r);
   WHEN 'prize' THEN v_prize:=r->>'name'; content_:=content_||jsonb_build_array(r);
   WHEN 'code' THEN content_:=content_||jsonb_build_array(jsonb_build_object('kind','code','label',r->>'label','code',v_code.code));
   WHEN 'greeting' THEN content_:=content_||jsonb_build_array(jsonb_build_object('kind','greeting','text',replace(r->>'text','{שם}',v_alias)));
   WHEN 'ticket' THEN
    UPDATE public.gm_r56_boxes SET tickets_issued=tickets_issued+1 WHERE id=b.id RETURNING tickets_issued INTO v_ticket;
    content_:=content_||jsonb_build_array(jsonb_build_object('kind','ticket','label',r->>'label','number',v_ticket));
   WHEN 'unlock_mission' THEN
    v_mission:=(r->>'mission_id')::uuid;
    SELECT m.title INTO v_title FROM public.missions m WHERE m.id=v_mission AND m.campaign_id=b.campaign_id;
    content_:=content_||jsonb_build_array(jsonb_build_object('kind','unlock_mission','mission_id',v_mission,'title',coalesce(v_title,'')));
   ELSE content_:=content_||jsonb_build_array(r);
  END CASE;
 END LOOP;
 INSERT INTO public.gm_r56_box_grants(id,campaign_id,run_id,profile_id,box_id,box_version,source,request_id,granted_by,design,title,teaser,content,points,prize_name,prize_state)
  VALUES(v_id,b.campaign_id,p_run,p_profile,b.id,b.version,p_source,coalesce(p_request,v_id),CASE WHEN p_source='manual' THEN p_actor END,
   b.design,b.title,b.teaser,content_,v_points,v_prize,CASE WHEN v_prize IS NOT NULL THEN 'PENDING' END);
 IF v_code.id IS NOT NULL THEN UPDATE public.gm_r56_box_codes SET grant_id=v_id WHERE id=v_code.id; END IF;
 UPDATE public.gm_r56_boxes SET granted_count=granted_count+1, prize_reserved=prize_reserved+CASE WHEN v_prize IS NOT NULL THEN 1 ELSE 0 END WHERE id=b.id;
 -- A bonus-task unlock is written when the box is OPENED (gm_r56_open_box), never at grant time (review P2-R1-03).
 -- Points: the existing S34 adjustment path (gm_score_adjustments, inside gm_effective_score_ledger), as the campaign owner,
 -- request_id = this grant id, registered first as derived points: no trigger metric counts it (no chain, review P2-R1-02).
 IF v_points>0 THEN
  INSERT INTO public.gm_r56_derived_requests(run_id,request_id,source) VALUES(p_run,v_id,'box');
  PERFORM public.gm_adjust_score(v_owner,b.campaign_id,p_run,p_profile,v_id,v_points::bigint,'תיבת הפתעה: '||b.title);
 END IF;
 INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata)
  VALUES(c.organization_id,b.campaign_id,CASE WHEN p_source='manual' THEN p_actor END,'box.granted',v_id,
   jsonb_build_object('box_id',b.id,'run_id',p_run,'profile_id',p_profile,'source',p_source,'points',v_points,'prize',v_prize IS NOT NULL,'code',v_code.id IS NOT NULL)||CASE WHEN v_drawn IS NOT NULL THEN jsonb_build_object('drawn',v_drawn) ELSE '{}'::jsonb END);
 RETURN v_id;
END $f$;

COMMIT;
