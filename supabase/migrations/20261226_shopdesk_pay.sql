-- Pro is paid in advance for a month or a year. Only the server writes here; a shop can only read its own rows.
create table if not exists public.shopdesk_plans (
  user_id uuid primary key references auth.users(id) on delete cascade,
  pro_until timestamptz not null,
  updated_at timestamptz not null default now()
);
create table if not exists public.shopdesk_orders (
  order_id text primary key,
  user_id uuid references auth.users(id) on delete set null, -- the payment record stays when an account is deleted
  cycle text not null check (cycle in ('month','year')),
  amount integer not null check (amount > 0), -- paise
  status text not null default 'created' check (status in ('created','paid')),
  payment_id text unique,
  live boolean not null,
  created_at timestamptz not null default now(),
  paid_at timestamptz
);
create index if not exists shopdesk_orders_user on public.shopdesk_orders (user_id, created_at desc);
alter table public.shopdesk_plans enable row level security;
alter table public.shopdesk_orders enable row level security;
revoke all on public.shopdesk_plans, public.shopdesk_orders from anon, authenticated;
grant select on public.shopdesk_plans, public.shopdesk_orders to authenticated;
grant all on public.shopdesk_plans, public.shopdesk_orders to service_role;
drop policy if exists "own plan" on public.shopdesk_plans;
create policy "own plan" on public.shopdesk_plans for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "own orders" on public.shopdesk_orders;
create policy "own orders" on public.shopdesk_orders for select to authenticated using ((select auth.uid()) = user_id);

-- Marks an order paid and adds the time once, however often it is called.
create or replace function public.shopdesk_grant(p_order text, p_payment text) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare o public.shopdesk_orders; until timestamptz; step interval;
begin
  select * into o from public.shopdesk_orders where order_id = p_order for update;
  if not found or o.user_id is null then return null; end if;
  if o.status <> 'paid' then
    update public.shopdesk_orders set status = 'paid', payment_id = p_payment, paid_at = now() where order_id = p_order;
    step := case o.cycle when 'year' then interval '1 year' else interval '1 month' end;
    insert into public.shopdesk_plans as p (user_id, pro_until) values (o.user_id, now() + step)
      on conflict (user_id) do update set pro_until = greatest(p.pro_until, now()) + step, updated_at = now();
  end if;
  select pro_until into until from public.shopdesk_plans where user_id = o.user_id;
  return until;
end $$;
revoke all on function public.shopdesk_grant(text, text) from public, anon, authenticated;
grant execute on function public.shopdesk_grant(text, text) to service_role;
