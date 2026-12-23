-- Local wall-clock times are paired with the existing campsite dates.
alter table public.trips
  add column if not exists arrival_time time(0),
  add column if not exists departure_time time(0),
  add column if not exists meeting_point varchar(160);

-- PostgreSQL requires recreating the function when its result columns change.
drop function if exists public.get_trip_by_invite(text);
create or replace function public.get_trip_by_invite(code text)
returns table (
  id uuid,
  name text,
  location_name text,
  start_date date,
  end_date date,
  arrival_time time,
  departure_time time,
  meeting_point text,
  member_count bigint
)
language sql security definer set search_path = '' as $$
  select t.id, t.name, t.location_name, t.start_date, t.end_date,
    t.arrival_time, t.departure_time, t.meeting_point::text,
    (select count(*) from public.trip_members tm where tm.trip_id = t.id)
  from public.trips t
  where t.invite_code = code
  limit 1;
$$;

revoke all on function public.get_trip_by_invite(text) from public;
grant execute on function public.get_trip_by_invite(text) to anon, authenticated;
