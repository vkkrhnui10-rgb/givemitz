-- R110 CANDIDATE (Duet parts 1 and 10, 24.12.2026). NOT APPLIED. After R107.
--  1  "everyone competes for their own place" chosen in the wizard did not switch the personal board on, and the page then said
--     there are no winners here. The board now follows the kind of competition the owner chose (the add-ons screen still decides).
--  2  a refund request the operator marked as handled left the order paid: a package that was never used could still be activated
--     after the money went back. An unused order becomes REFUNDED. A package that was already used is not touched: that is the
--     owner's refund policy, not a rule of the database.
BEGIN;
CREATE FUNCTION pg_temp.r110_sub(p_fn text, p_md5 text, VARIADIC p_pairs text[]) RETURNS void LANGUAGE plpgsql AS $h$
DECLARE f regprocedure:=to_regprocedure(p_fn); s text; i int; h text;
BEGIN
 IF f IS NULL THEN RAISE EXCEPTION 'R110_VERSION_DRIFT: % missing',p_fn USING errcode='55000'; END IF;
 SELECT md5(regexp_replace(regexp_replace(prosrc,'--[^\n]*','','g'),'\s+','','g')) INTO h FROM pg_proc WHERE oid=f;
 IF h<>p_md5 THEN RAISE EXCEPTION 'R110_VERSION_DRIFT: % changed (%)',p_fn,h USING errcode='55000'; END IF;
 s:=pg_get_functiondef(f);
 FOR i IN 1..array_length(p_pairs,1) BY 2 LOOP
  IF length(s)-length(replace(s,p_pairs[i],''))<>length(p_pairs[i]) THEN RAISE EXCEPTION 'R110_VERSION_DRIFT: anchor % not found once in %',(i+1)/2,p_fn USING errcode='55000'; END IF;
  s:=replace(s,p_pairs[i],p_pairs[i+1]);
 END LOOP;
 EXECUTE s;
END $h$;
SELECT pg_temp.r110_sub('public.gm_default_campaign_modules(uuid)','c572d88afa37b890a166f94f71fb66b0',
 $a$'individual_leaderboard',false,$a$,$a$'individual_leaderboard',c.competition_mode IN ('personal','both'),$a$,
 -- the platform's defaults per kind of organisation say "off"; the owner's own choice of a personal competition is stronger
 $a$      WHEN 'personal_levels' THEN (k.value)::text='true'$a$,$a$      WHEN 'personal_levels' THEN (k.value)::text='true'
      WHEN 'individual_leaderboard' THEN (b.m->>'individual_leaderboard')::boolean OR (k.value)::text='true'$a$);
SELECT pg_temp.r110_sub('public.gm_r60_admin(uuid,text,jsonb)','5c71be370af58041acf9a2cf621efe75',
 $a$  INSERT INTO public.gm_operator_audit(actor_id,action,metadata) VALUES(p_actor,'support.updated',$a$,
 $a$  IF v_req.kind='REFUND' AND st='RESOLVED' THEN UPDATE public.payment_orders po SET state='REFUNDED' WHERE po.id=v_req.order_id AND po.state='VERIFIED'
   AND NOT EXISTS(SELECT 1 FROM public.gm_paid_redemptions pr WHERE pr.order_id=po.id); END IF;
  INSERT INTO public.gm_operator_audit(actor_id,action,metadata) VALUES(p_actor,'support.updated',$a$);
COMMIT;
