do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
end $$;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$ select '10000000-0000-0000-0000-000000000001'::uuid $$;
create table public.trips (id uuid primary key, lat double precision, lng double precision, start_date date, end_date date, description text);
create table public.packing_items (id uuid primary key default gen_random_uuid(), trip_id uuid, category text, name text, quantity integer, is_custom boolean, item_type text, scaled_multiplier text, weather_highlight text, highlight_reason text, priority_override text, created_at timestamptz default now());
create table public.item_claims (id uuid primary key default gen_random_uuid(), item_id uuid references public.packing_items(id) on delete cascade, user_id uuid, note text, quantity_claimed integer);
create function public.is_trip_member(uuid, uuid) returns boolean language sql stable as $$ select true $$;
insert into public.trips values ('20000000-0000-0000-0000-000000000001', 51, -9, '2026-07-01', '2026-07-03', 'Before');
