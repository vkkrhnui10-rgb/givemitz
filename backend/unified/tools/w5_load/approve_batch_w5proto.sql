-- W5 PROTOTYPE for the throwaway load DB only (tools/w5_load/bench_sequence.sh). NOT a candidate, never apply to staging.
-- The real change is requested from worker 1 in requests/ws-perf.md (new candidate with drift guard).
CREATE OR REPLACE FUNCTION public.gm_approve_batch(p_owner uuid, p_submission_ids uuid[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_id uuid; v_result text; v_output jsonb:='[]'::jsonb; v_state text;
begin
 if p_owner is null or p_submission_ids is null or array_length(p_submission_ids,1) not between 1 and 20
    or array_position(p_submission_ids,null) is not null then
   raise exception 'Invalid approval batch' using errcode='22023';
 end if;
 -- W5 prototype: one lock order for every batch (profile rows, then submissions), so concurrent
 -- reviewers of the same campaign wait briefly instead of deadlocking.
 PERFORM 1 FROM public.participant_profiles p WHERE p.id IN (SELECT s.profile_id FROM public.submissions s WHERE s.id=ANY(p_submission_ids)) ORDER BY p.id FOR UPDATE;
 PERFORM 1 FROM public.submissions s WHERE s.id=ANY(p_submission_ids) ORDER BY s.id FOR UPDATE;
 foreach v_id in array p_submission_ids loop
   begin
     v_result:=public.gm_approve(p_owner,v_id);
     v_output:=v_output||jsonb_build_array(jsonb_build_object(
       'submission_id',v_id,'status',v_result
     ));
   exception when others then
     get stacked diagnostics v_state=RETURNED_SQLSTATE;
     -- No raw database exception or existence/ownership detail leaks to caller.
     v_output:=v_output||jsonb_build_array(jsonb_build_object(
       'submission_id',v_id,
       'status',case when v_state in ('40001','40P01','53300','53400') then 'RETRY' else 'REJECTED' end
     ));
   end;
 end loop;
 return v_output;
end $function$

;
