-- S18: defense in depth, remove the default PUBLIC EXECUTE grant on the
-- ledger immutability trigger function. It is fired by PostgreSQL triggers,
-- never called via the browser Data API.
revoke all on function public.reject_ledger_mutation() from PUBLIC, anon, authenticated;
grant execute on function public.reject_ledger_mutation() to service_role;
