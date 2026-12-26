-- Messages the owner writes in the app: a bell message, a popup, or news about a new version. Phone alerts are sent by the notify function.
create table if not exists public.shopdesk_admins (user_id uuid primary key references auth.users(id) on delete cascade); -- add a row by hand to make someone an owner
alter table public.shopdesk_admins enable row level security;
revoke all on public.shopdesk_admins from public, anon, authenticated;
grant all on public.shopdesk_admins to service_role;
create or replace function public.shopdesk_is_admin() returns boolean
language sql stable security definer set search_path = '' as $$ select exists (select 1 from public.shopdesk_admins where user_id = (select auth.uid())) $$;
revoke all on function public.shopdesk_is_admin() from public, anon;
grant execute on function public.shopdesk_is_admin() to authenticated, service_role;

create table if not exists public.shopdesk_notices (
  id bigint generated always as identity primary key,
  kind text not null default 'bell' check (kind in ('bell','popup','update')),
  title text not null check (char_length(title) between 1 and 80), title_te text not null default '' check (char_length(title_te) <= 80),
  body text not null default '' check (char_length(body) <= 400), body_te text not null default '' check (char_length(body_te) <= 400),
  btn text not null default '' check (char_length(btn) <= 30), btn_te text not null default '' check (char_length(btn_te) <= 30),
  link text not null default '' constraint shopdesk_notices_link_check check (link = '' or link ~ '^#[a-z-]{1,30}$' or (char_length(link) between 12 and 300 and link ~ '^https://[^[:space:]"''<>]+$')),
  audience text not null default 'all' check (audience in ('all','shops','free','pro','visitors')),
  active boolean not null default true, starts_at timestamptz not null default now(), ends_at timestamptz,
  pushed_at timestamptz, pushed_to integer not null default 0, created_at timestamptz not null default now()
);
create index if not exists shopdesk_notices_live on public.shopdesk_notices (active, starts_at desc);
alter table public.shopdesk_notices enable row level security;
revoke all on public.shopdesk_notices from anon, authenticated;
grant select on public.shopdesk_notices to anon, authenticated;
grant insert (kind,title,title_te,body,body_te,btn,btn_te,link,audience,active,starts_at,ends_at), update (kind,title,title_te,body,body_te,btn,btn_te,link,audience,active,starts_at,ends_at), delete on public.shopdesk_notices to authenticated;
grant all on public.shopdesk_notices to service_role;
create policy "live notices for all" on public.shopdesk_notices for select to anon using (active and starts_at <= now() and (ends_at is null or ends_at > now()));
create policy "live notices, all for admin" on public.shopdesk_notices for select to authenticated using ((active and starts_at <= now() and (ends_at is null or ends_at > now())) or (select public.shopdesk_is_admin()));
create policy "admin adds" on public.shopdesk_notices for insert to authenticated with check ((select public.shopdesk_is_admin()));
create policy "admin edits" on public.shopdesk_notices for update to authenticated using ((select public.shopdesk_is_admin())) with check ((select public.shopdesk_is_admin()));
create policy "admin deletes" on public.shopdesk_notices for delete to authenticated using ((select public.shopdesk_is_admin()));

-- one row for each phone or computer with alerts on; only the notify function touches it
create table if not exists public.shopdesk_push (endpoint text primary key, user_id uuid not null references auth.users(id) on delete cascade, p256dh text not null, auth text not null, lang text not null default 'en', digest text not null default '', created_at timestamptz not null default now());
create index if not exists shopdesk_push_user on public.shopdesk_push (user_id);
-- keys the notify function makes for itself
create table if not exists public.shopdesk_config (key text primary key, value jsonb not null);
alter table public.shopdesk_push enable row level security; alter table public.shopdesk_config enable row level security;
revoke all on public.shopdesk_push, public.shopdesk_config from public, anon, authenticated;
grant all on public.shopdesk_push, public.shopdesk_config to service_role;
insert into public.shopdesk_config values ('cron', to_jsonb(encode(extensions.gen_random_bytes(32),'hex'))) on conflict do nothing;
-- shopdesk_delete_my_account() also got: delete from public.shopdesk_push where user_id = me;

-- 09:00 in India
create extension if not exists pg_net;
select cron.schedule('shopdesk-morning-alerts', '30 3 * * *', $c$
  select net.http_post(url := 'https://abepvnyunreausmanvum.supabase.co/functions/v1/notify',
    headers := jsonb_build_object('Content-Type','application/json','x-cron-key',(select value #>> '{}' from public.shopdesk_config where key = 'cron')),
    body := '{"action":"daily"}'::jsonb, timeout_milliseconds := 60000) $c$);
