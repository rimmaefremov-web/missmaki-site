-- Maintenance metadata only; existing business data are not changed.
create schema if not exists missmaki_maintenance;
revoke all on schema missmaki_maintenance from public,anon,authenticated;
create table if not exists missmaki_maintenance.migrations(version integer primary key,sha256 text not null,applied_at timestamptz not null default now());
revoke all on missmaki_maintenance.migrations from public,anon,authenticated;
create or replace function missmaki_maintenance.apply(p_version integer,p_sha text,p_sql text) returns text language plpgsql security definer set search_path='' as $$
declare previous text;
begin
 perform pg_advisory_xact_lock(110013);
 select sha256 into previous from missmaki_maintenance.migrations where version=p_version;
 if found then
  if previous<>p_sha then raise exception 'Changed applied migration';end if;
  return 'already-applied';
 end if;
 if p_version<>coalesce((select max(version)+1 from missmaki_maintenance.migrations),13) then raise exception 'Migration sequence mismatch';end if;
 if p_version=13 and to_regprocedure('public.preorder_schedule(date)') is not null then raise exception 'Unrecorded 013 requires explicit reconciliation';end if;
 if p_sha!~'^[a-f0-9]{64}$' then raise exception 'Invalid checksum';end if;
 execute p_sql;
 insert into missmaki_maintenance.migrations(version,sha256) values(p_version,p_sha);
 return 'applied';
end$$;
revoke all on function missmaki_maintenance.apply(integer,text,text) from public,anon,authenticated;
