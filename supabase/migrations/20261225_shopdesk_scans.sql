-- Counts AI bill readings so one account, or a bad day, cannot run up the AI cost.
create table if not exists public.shopdesk_scans (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  ts timestamptz not null default now()
);
create index if not exists shopdesk_scans_user_ts on public.shopdesk_scans (user_id, ts);
create index if not exists shopdesk_scans_ts on public.shopdesk_scans (ts);
alter table public.shopdesk_scans enable row level security; -- no policies: only the function below touches it
revoke all on public.shopdesk_scans from anon, authenticated;

create or replace function public.shopdesk_scan_allow() returns text
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then return 'login'; end if;
  perform pg_advisory_xact_lock(727401);
  if (select count(*) from public.shopdesk_scans where ts > now() - interval '1 day') >= 200 then return 'busy'; end if;
  if (select count(*) from public.shopdesk_scans where user_id = me and ts >= date_trunc('month', now())) >= 30 then return 'limit'; end if;
  insert into public.shopdesk_scans (user_id) values (me);
  return 'ok';
end $$;
revoke all on function public.shopdesk_scan_allow() from public, anon;
grant execute on function public.shopdesk_scan_allow() to authenticated;
