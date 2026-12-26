-- Free daily backup of every shop, kept in the same database. It protects against a mistake or a bad sync, not against losing the whole project.
create extension if not exists pg_cron;
create table if not exists public.shopdesk_backups (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  data jsonb not null,
  data_updated_at timestamptz,
  taken_at timestamptz not null default now()
);
create index if not exists shopdesk_backups_user on public.shopdesk_backups (user_id, taken_at desc);
alter table public.shopdesk_backups enable row level security; -- no policy: nobody but the server can read it
revoke all on public.shopdesk_backups from public, anon, authenticated;
grant all on public.shopdesk_backups to service_role;

-- Copies each shop that changed since its last copy. Copies older than 14 days go, but the newest one always stays.
create or replace function public.shopdesk_backup_now() returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  insert into public.shopdesk_backups (user_id, data, data_updated_at)
    select d.user_id, d.data, d.updated_at from public.shopdesk_data d
    where d.data is distinct from (select b.data from public.shopdesk_backups b where b.user_id = d.user_id order by b.taken_at desc, b.id desc limit 1);
  get diagnostics n = row_count;
  delete from public.shopdesk_backups b where b.taken_at < now() - interval '14 days'
    and exists (select 1 from public.shopdesk_backups x where x.user_id = b.user_id and x.id > b.id);
  return n;
end $$;

-- Puts one copy back. The present data is copied first, so a restore can itself be undone.
create or replace function public.shopdesk_restore(p_backup bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare b public.shopdesk_backups;
begin
  select * into b from public.shopdesk_backups where id = p_backup;
  if not found then return 'no such backup'; end if;
  insert into public.shopdesk_backups (user_id, data, data_updated_at) select user_id, data, updated_at from public.shopdesk_data where user_id = b.user_id;
  -- savedAt is moved to now, so a phone holding the newer bad copy takes this one
  insert into public.shopdesk_data (user_id, data) values (b.user_id, jsonb_set(b.data, '{savedAt}', to_jsonb((extract(epoch from now()) * 1000)::bigint)))
    on conflict (user_id) do update set data = excluded.data;
  return 'restored';
end $$;
revoke all on function public.shopdesk_backup_now(), public.shopdesk_restore(bigint) from public, anon, authenticated;
grant execute on function public.shopdesk_backup_now(), public.shopdesk_restore(bigint) to service_role;

-- Deleting an account deletes its backups too.
create or replace function public.shopdesk_delete_my_account() returns text
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); other int;
begin
  if me is null then raise exception 'not signed in'; end if;
  delete from public.shopdesk_data where user_id = me;
  delete from public.shopdesk_backups where user_id = me;
  -- the login is shared with the other Pro Apps: keep it if it is the admin or another app still has data for it
  if exists (select 1 from auth.users u where u.id = me and lower(u.email) = 'support.proapps@gmail.com') then return 'data_deleted'; end if;
  select (select count(*) from public.leadagent_data where user_id = me)
       + (select count(*) from public.marketvedapro_data where user_id = me)
       + (select count(*) from public.marketvedapro_chats where user_id = me) into other;
  if other = 0 then delete from auth.users where id = me; return 'deleted'; end if;
  return 'data_deleted';
end $$;

-- 02:30 in India, every night
select cron.schedule('shopdesk-daily-backup', '0 21 * * *', 'select public.shopdesk_backup_now()');
