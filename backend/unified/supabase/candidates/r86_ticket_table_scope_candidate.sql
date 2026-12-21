-- R86 CANDIDATE (M5 in docs/FINISH_REPORT.md). NOT APPLIED. Disposable PG first, then staging after the owner's "כן".
-- The two raffle ticket tables (gm_r78_ticket_table, gm_r75_ticket_table) were open to the owner or ANY active staff row,
-- with full names of every participant in the campaign. Now:
--  * full table with names: the owner, or a co-manager (role 'manager', no group, with the 'review' permission);
--  * a staff member with a group (a guide or teacher with 'review' or 'coach', or a manager tied to a group): names of their group only,
--    and the totals count only their group;
--  * anyone else on the staff (a read-only viewer, or staff without 'review'/'coach'): totals for the whole campaign, rows=[] (no names).
-- Same answer shape as before (people, tickets, counts_in_final, rows), plus 'scope'. Not staff at all: Forbidden, as before.
-- Drift guard: both functions must be exactly the R75 / R78 bodies (md5 of prosrc); a second run is refused.
BEGIN;
DO $guard$ BEGIN
 IF to_regprocedure('public.gm_r78_ticket_table(uuid,uuid,uuid,text)') IS NULL OR to_regprocedure('public.gm_r75_ticket_table(uuid,uuid,uuid,date)') IS NULL
  OR to_regclass('public.gm_campaign_staff') IS NULL THEN RAISE EXCEPTION 'R86_VERSION_DRIFT: R75/R78/S43 missing' USING errcode='55000'; END IF;
 IF to_regprocedure('public.gm_r86_ticket_scope(uuid,uuid)') IS NOT NULL THEN RAISE EXCEPTION 'R86_VERSION_DRIFT: already applied' USING errcode='55000'; END IF;
 IF (SELECT md5(prosrc) FROM pg_proc WHERE oid='public.gm_r78_ticket_table(uuid,uuid,uuid,text)'::regprocedure)<>'335f1399199e595514ac58d420d6bf98'
  OR (SELECT md5(prosrc) FROM pg_proc WHERE oid='public.gm_r75_ticket_table(uuid,uuid,uuid,date)'::regprocedure)<>'556e11adec031c781e4946cbeaf57509' THEN
  RAISE EXCEPTION 'R86_VERSION_DRIFT: ticket tables are not the R75/R78 bodies' USING errcode='55000'; END IF;
END $guard$;

-- {"mode":"all"|"group"|"summary","group_id":...}; not the owner and not active staff: Forbidden
CREATE FUNCTION public.gm_r86_ticket_scope(p_user uuid,p_campaign uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $f$
DECLARE s public.gm_campaign_staff%ROWTYPE;
BEGIN
 IF p_user IS NULL OR p_campaign IS NULL THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 IF EXISTS(SELECT 1 FROM public.campaigns ca JOIN public.organizations o ON o.id=ca.organization_id WHERE ca.id=p_campaign AND o.owner_id=p_user) THEN
  RETURN '{"mode":"all","group_id":null}'::jsonb; END IF;
 SELECT * INTO s FROM public.gm_campaign_staff WHERE campaign_id=p_campaign AND user_id=p_user AND active;
 IF NOT FOUND THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 IF s.role='manager' AND s.group_id IS NULL AND 'review'=ANY(s.permissions) THEN RETURN '{"mode":"all","group_id":null}'::jsonb; END IF;
 IF s.group_id IS NOT NULL AND s.role IN ('manager','guide') AND (s.permissions && ARRAY['review','coach']::text[]) THEN
  RETURN jsonb_build_object('mode','group','group_id',s.group_id); END IF;
 RETURN '{"mode":"summary","group_id":null}'::jsonb;
END $f$;

CREATE OR REPLACE FUNCTION public.gm_r78_ticket_table(p_user uuid,p_campaign uuid,p_run uuid,p_query text DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $f$
DECLARE rows_ jsonb; v_people int; v_tickets bigint; v_final boolean; v_q text:=nullif(btrim(coalesce(p_query,'')),''); sc jsonb; v_mode text; v_group uuid;
BEGIN
 IF v_q IS NOT NULL AND char_length(v_q)>40 THEN RAISE EXCEPTION 'Invalid request' USING errcode='22023'; END IF;
 IF p_run IS NULL THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 sc:=public.gm_r86_ticket_scope(p_user,p_campaign); v_mode:=sc->>'mode'; v_group:=(sc->>'group_id')::uuid;
 IF NOT EXISTS(SELECT 1 FROM public.campaign_runs WHERE id=p_run AND campaign_id=p_campaign) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 -- a summary never searches by name
 IF v_mode='summary' THEN v_q:=NULL; END IF;
 v_final:=public.gm_r37_task_final(p_campaign);
 WITH d AS (SELECT profile_id,count(*)::bigint n FROM public.gm_daily_surprise_claims WHERE run_id=p_run GROUP BY 1),
 k AS (SELECT l.profile_id,sum(l.amount)::bigint n FROM public.reward_ledger l
        JOIN public.submissions s ON s.id=l.submission_id AND s.campaign_id=l.campaign_id AND s.run_id=l.run_id AND s.profile_id=l.profile_id
        WHERE l.run_id=p_run AND l.amount>0 AND s.status='APPROVED' GROUP BY 1),
 g AS (SELECT profile_id,sum(tickets)::bigint n FROM public.gm_r78_ticket_grants WHERE run_id=p_run GROUP BY 1),
 u AS (SELECT pa.profile_id, coalesce(d.n,0) daily, coalesce(k.n,0) tasks, coalesce(g.n,0) manager, coalesce(d.n,0)+coalesce(k.n,0)+coalesce(g.n,0) total, pp.alias
       FROM public.participations pa JOIN public.participant_profiles pp ON pp.id=pa.profile_id AND pp.archived_at IS NULL AND pp.campaign_id=p_campaign
       LEFT JOIN d ON d.profile_id=pa.profile_id LEFT JOIN k ON k.profile_id=pa.profile_id LEFT JOIN g ON g.profile_id=pa.profile_id
       WHERE pa.run_id=p_run AND (v_mode<>'group' OR pp.group_id=v_group)
        AND (v_q IS NULL OR pp.alias ILIKE replace(replace(replace(v_q,'\','\\'),'%','\%'),'_','\_')||'%'))
 SELECT (SELECT count(*) FROM u),(SELECT coalesce(sum(total),0) FROM u),
  CASE WHEN v_mode='summary' THEN '[]'::jsonb ELSE
  (SELECT coalesce(jsonb_agg(jsonb_build_object('profile_id',x.profile_id,'name',x.alias,'daily',x.daily,'tasks',x.tasks,'manager',x.manager,'total',x.total)
        ORDER BY x.total DESC,x.alias,x.profile_id),'[]')
   FROM (SELECT * FROM u ORDER BY total DESC,alias,profile_id LIMIT 200) x) END
 INTO v_people,v_tickets,rows_;
 RETURN jsonb_build_object('people',v_people,'tickets',v_tickets,'counts_in_final',v_final,'rows',rows_,'scope',v_mode);
END $f$;

CREATE OR REPLACE FUNCTION public.gm_r75_ticket_table(p_user uuid, p_campaign uuid, p_run uuid, p_day date) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $f$
DECLARE rows_ jsonb; v_people integer; v_tickets integer; sc jsonb; v_mode text; v_group uuid;
BEGIN
 IF p_user IS NULL OR p_campaign IS NULL OR p_run IS NULL THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 sc:=public.gm_r86_ticket_scope(p_user,p_campaign); v_mode:=sc->>'mode'; v_group:=(sc->>'group_id')::uuid;
 IF NOT EXISTS(SELECT 1 FROM public.campaign_runs WHERE id=p_run AND campaign_id=p_campaign) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 WITH t AS (SELECT c.profile_id, count(*)::int AS n FROM public.gm_daily_surprise_claims c
   JOIN public.participant_profiles pp ON pp.id=c.profile_id
   WHERE c.run_id=p_run AND (p_day IS NULL OR c.campaign_day=p_day) AND (v_mode<>'group' OR pp.group_id=v_group) GROUP BY c.profile_id)
 SELECT (SELECT count(*) FROM t), (SELECT coalesce(sum(n),0) FROM t),
  CASE WHEN v_mode='summary' THEN '[]'::jsonb ELSE
  (SELECT coalesce(jsonb_agg(jsonb_build_object('name',pp.alias,'tickets',x.n) ORDER BY x.n DESC, pp.alias),'[]')
    FROM (SELECT * FROM t ORDER BY n DESC LIMIT 200) x JOIN public.participant_profiles pp ON pp.id=x.profile_id) END
 INTO v_people, v_tickets, rows_;
 RETURN jsonb_build_object('day',p_day,'people',v_people,'tickets',v_tickets,'rows',rows_,'scope',v_mode);
END $f$;

REVOKE ALL ON FUNCTION public.gm_r86_ticket_scope(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r86_ticket_scope(uuid,uuid) TO service_role;
REVOKE ALL ON FUNCTION public.gm_r78_ticket_table(uuid,uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r78_ticket_table(uuid,uuid,uuid,text) TO service_role;
REVOKE ALL ON FUNCTION public.gm_r75_ticket_table(uuid,uuid,uuid,date) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r75_ticket_table(uuid,uuid,uuid,date) TO service_role;
COMMIT;
