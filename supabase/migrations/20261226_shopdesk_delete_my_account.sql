create or replace function public.shopdesk_delete_my_account() returns text
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); other int;
begin
  if me is null then raise exception 'not signed in'; end if;
  delete from public.shopdesk_data where user_id = me;
  -- the login is shared with the other Pro Apps: keep it if it is the admin or another app still has data for it
  if exists (select 1 from auth.users u where u.id = me and lower(u.email) = 'support.proapps@gmail.com') then return 'data_deleted'; end if;
  select (select count(*) from public.leadagent_data where user_id = me)
       + (select count(*) from public.marketvedapro_data where user_id = me)
       + (select count(*) from public.marketvedapro_chats where user_id = me) into other;
  if other = 0 then delete from auth.users where id = me; return 'deleted'; end if;
  return 'data_deleted';
end $$;
revoke all on function public.shopdesk_delete_my_account() from public, anon;
grant execute on function public.shopdesk_delete_my_account() to authenticated;
