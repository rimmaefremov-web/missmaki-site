-- Restrictive policy only for the backup bucket; other buckets retain their existing policies.
begin;
do $$begin
 if not exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='storage' and c.relname='objects' and c.relrowsecurity) then raise exception 'Storage RLS must be enabled';end if;
end$$;
drop policy if exists missmaki_backup_isolation on storage.objects;
create policy missmaki_backup_isolation on storage.objects as restrictive for all to anon,authenticated
 using (bucket_id<>'missmaki-private-backups') with check (bucket_id<>'missmaki-private-backups');
commit;
