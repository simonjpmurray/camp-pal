\set ON_ERROR_STOP on
-- Run after schema.sql on a local Supabase test database only.
begin;
insert into auth.users (id, is_anonymous) values
  ('00000000-0000-4000-8000-000000000101', true),
  ('00000000-0000-4000-8000-000000000102', false);

-- Older guest organisers must retain read and edit rights.
insert into public.trips (name, location_name, lat, lng, start_date, end_date, invite_code, creator_id)
values ('Older trip', 'Lake', 1, 1, current_date, current_date, 'existing-guest', '00000000-0000-4000-8000-000000000101');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000101","is_anonymous":true}';
do $$
begin
  update public.trips set name = 'Edited trip' where invite_code = 'existing-guest';
  if not found then raise exception 'Lost legacy trip'; end if;
  begin
    insert into public.trips (name, location_name, lat, lng, start_date, end_date, invite_code, creator_id)
    values ('Guest', 'Lake', 1, 1, current_date, current_date, 'guest-new', auth.uid());
    raise exception 'Guest should not be able to create trips';
  exception when insufficient_privilege then null;
  end;
end $$;

set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000102","is_anonymous":false}';
insert into public.trips (name, location_name, lat, lng, start_date, end_date, invite_code, creator_id)
values ('Host', 'Lake', 1, 1, current_date, current_date, 'registered-host', auth.uid());
do $$
begin
  insert into public.trips (name, location_name, lat, lng, start_date, end_date, invite_code, creator_id)
  values ('Other', 'Lake', 1, 1, current_date, current_date, 'wrong-owner', '00000000-0000-4000-8000-000000000101');
  raise exception 'Creator must match the signed-in user';
exception when insufficient_privilege then null;
end $$;
rollback;
