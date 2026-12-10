-- GiveMitz S13: one RPC for up to 20 owner-approved submissions.
-- Each item uses the EXISTING authoritative, exactly-once gm_approve RPC.
-- Partial result semantics: each item is a PostgreSQL subtransaction; no duplicate ledger grants.
-- Staging-only migration until real PG17 tests pass.
create or replace function public.gm_approve_batch(p_owner uuid,p_submission_ids uuid[])
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_id uuid; v_result text; v_output jsonb:='[]'::jsonb; v_state text;
begin
 if p_owner is null or p_submission_ids is null or array_length(p_submission_ids,1) not between 1 and 20
    or array_position(p_submission_ids,null) is not null then
   raise exception 'Invalid approval batch' using errcode='22023';
 end if;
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
end $$;
revoke all on function public.gm_approve_batch(uuid,uuid[]) from public,anon,authenticated;
grant execute on function public.gm_approve_batch(uuid,uuid[]) to service_role;
