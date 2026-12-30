-- Enable UUID extension
create extension if not exists "uuid-ossp";

-- Users (mirrors auth.users)
-- `email` is nullable: anonymous sign-ins (Supabase Anonymous Auth) create an
-- auth.users row with a null email, and the handle_new_user() trigger mirrors
-- that here. A null email is replaced when the user later upgrades (linkIdentity
-- / updateUser). NULLs are distinct under the unique index, so many anonymous
-- users coexist fine.
create table if not exists public.users (
  id uuid references auth.users(id) on delete cascade primary key,
  email text unique,
  name text not null default '',
  avatar_url text,
  created_at timestamptz default now()
);

-- Idempotent: relax the NOT NULL on pre-existing deployments where the table
-- was created before anonymous sign-ins were supported.
alter table public.users alter column email drop not null;

-- Trips
create table if not exists public.trips (
  id uuid default uuid_generate_v4() primary key,
  name text not null,
  location_name text not null,
  lat double precision not null,
  lng double precision not null,
  start_date date not null,
  end_date date not null,
  description text,
  invite_code text not null unique,
  creator_id uuid references public.users(id) on delete cascade not null,
  created_at timestamptz default now()
);

-- Local wall-clock times are paired with the existing campsite dates.
alter table public.trips
  add column if not exists arrival_time time(0),
  add column if not exists departure_time time(0),
  add column if not exists meeting_point varchar(160);

-- Trip members
create table if not exists public.trip_members (
  id uuid default uuid_generate_v4() primary key,
  trip_id uuid references public.trips(id) on delete cascade not null,
  user_id uuid references public.users(id) on delete cascade not null,
  role text not null default 'member' check (role in ('creator', 'member')),
  joined_at timestamptz default now(),
  unique(trip_id, user_id)
);

-- Packing items
create table if not exists public.packing_items (
  id uuid default uuid_generate_v4() primary key,
  trip_id uuid references public.trips(id) on delete cascade not null,
  category text not null,
  name text not null,
  quantity integer not null default 1,
  is_custom boolean not null default false,
  weather_highlight text not null default 'grey' check (weather_highlight in ('red', 'yellow', 'grey')),
  highlight_reason text,
  created_at timestamptz default now()
);

-- Item claims
-- `note` is an optional free-text note / gear suggestion attached by the claimer.
-- Length is capped at 280 chars (defense-in-depth; the app also enforces it).
-- No extra RLS is needed: the note rides on a claim row already gated by the
-- "Users can manage/update own claims" (write: auth.uid() = user_id) and
-- "Trip members can view claims" (read) policies below.
create table if not exists public.item_claims (
  id uuid default uuid_generate_v4() primary key,
  item_id uuid references public.packing_items(id) on delete cascade not null,
  trip_id uuid references public.trips(id) on delete cascade not null,
  user_id uuid references public.users(id) on delete cascade not null,
  quantity_claimed integer not null default 1,
  confirmed boolean not null default false,
  note text check (note is null or char_length(note) <= 280),
  created_at timestamptz default now(),
  unique(item_id, user_id)
);

-- Messages
create table if not exists public.messages (
  id uuid default uuid_generate_v4() primary key,
  trip_id uuid references public.trips(id) on delete cascade not null,
  user_id uuid references public.users(id) on delete cascade not null,
  content text not null,
  pinned boolean not null default false,
  created_at timestamptz default now()
);

-- Notifications
create table if not exists public.notifications (
  id uuid default uuid_generate_v4() primary key,
  user_id uuid references public.users(id) on delete cascade not null,
  trip_id uuid references public.trips(id) on delete cascade not null,
  type text not null,
  message text not null,
  read boolean not null default false,
  created_at timestamptz default now()
);

-- Weather cache
create table if not exists public.weather_cache (
  id uuid default uuid_generate_v4() primary key,
  trip_id uuid references public.trips(id) on delete cascade not null unique,
  fetched_at timestamptz default now(),
  forecast_json jsonb not null
);

-- Push subscriptions
create table if not exists public.push_subscriptions (
  id uuid default uuid_generate_v4() primary key,
  user_id uuid references public.users(id) on delete cascade not null,
  subscription jsonb not null,
  created_at timestamptz default now()
);

-- =================== RLS POLICIES ===================

alter table public.users enable row level security;
alter table public.trips enable row level security;
alter table public.trip_members enable row level security;
alter table public.packing_items enable row level security;
alter table public.item_claims enable row level security;
alter table public.messages enable row level security;
alter table public.notifications enable row level security;
alter table public.weather_cache enable row level security;
alter table public.push_subscriptions enable row level security;

-- Membership check used by the policies below. SECURITY DEFINER so its read of
-- trip_members bypasses RLS. This is essential: a policy ON trip_members that
-- queries trip_members directly recurses forever ("infinite recursion detected
-- in policy for relation trip_members"). Routing every membership test through
-- this function breaks that cycle and keeps the other tables' policies cheap.
create or replace function public.is_trip_member(p_trip_id uuid, p_user_id uuid)
returns boolean
language sql security definer stable set search_path = public as $$
  select exists (
    select 1 from public.trip_members
    where trip_id = p_trip_id and user_id = p_user_id
  );
$$;
revoke all on function public.is_trip_member(uuid, uuid) from public;
grant execute on function public.is_trip_member(uuid, uuid) to anon, authenticated;

-- Users: authenticated users can read public profile fields, but not email addresses.
-- Emails remain available to each user through Supabase Auth (auth.getUser()).
revoke select on table public.users from public, anon, authenticated;
grant select (id, name, avatar_url, created_at) on table public.users to authenticated;

drop policy if exists "Users can read all profiles" on public.users;
create policy "Users can read all profiles" on public.users for select using (auth.uid() is not null);
drop policy if exists "Users can insert own profile" on public.users;
create policy "Users can insert own profile" on public.users for insert with check (auth.uid() = id);
-- Profile UPDATE is funnelled through update_my_profile() so users can't
-- rewrite the mirrored `email` field or change the primary key. The policy
-- itself is removed; only the security-definer function below can write.
drop policy if exists "Users can update own profile" on public.users;

create or replace function public.update_my_profile(new_name text, new_avatar_url text default null)
returns void
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'not authenticated';
  end if;
  if new_name is null or length(trim(new_name)) = 0 then
    raise exception 'name is required';
  end if;
  if length(new_name) > 80 then
    raise exception 'name too long';
  end if;
  update public.users
    set name = trim(new_name),
        avatar_url = coalesce(new_avatar_url, avatar_url)
    where id = uid;
end;
$$;
revoke all on function public.update_my_profile(text, text) from public;
grant execute on function public.update_my_profile(text, text) to authenticated;

-- Trips: members can see their trips
drop policy if exists "Trip members can view trips" on public.trips;
-- creator_id clause lets the creator read their trip via INSERT ... RETURNING
-- before the trip_members row exists (see createTrip in app/trips/new/actions.ts).
create policy "Trip members can view trips" on public.trips for select
  using (auth.uid() = creator_id or public.is_trip_member(id, auth.uid()));
-- Restrict new trips only. Existing guest organisers keep access to their trips.
drop policy if exists "Authenticated users can create trips" on public.trips;
drop policy if exists "Permanent users can create trips" on public.trips;
create policy "Permanent users can create trips" on public.trips for insert
  to authenticated
  with check (
    (select auth.uid()) = creator_id
    and ((select auth.jwt()) ->> 'is_anonymous') = 'false'
  );
drop policy if exists "Creators can update their trips" on public.trips;
create policy "Creators can update their trips" on public.trips for update
  using (auth.uid() = creator_id);
drop policy if exists "Creators can delete their trips" on public.trips;
create policy "Creators can delete their trips" on public.trips for delete
  using (auth.uid() = creator_id);

-- Invite-code membership is performed by this narrowly scoped RPC. Direct
-- member inserts are disabled below; callers cannot join by guessing a trip ID.
create or replace function public.join_trip_by_invite(code text)
returns void
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  target_trip_id uuid;
begin
  if uid is null then
    raise exception 'not authenticated';
  end if;

  select id into target_trip_id
    from public.trips
    where invite_code = code;

  if target_trip_id is null then
    raise exception 'invalid invite code';
  end if;

  insert into public.trip_members (trip_id, user_id, role)
    values (target_trip_id, uid, 'member')
    on conflict (trip_id, user_id) do nothing;
end;
$$;
revoke all on function public.join_trip_by_invite(text) from public;
grant execute on function public.join_trip_by_invite(text) to authenticated;

-- Trip members
drop policy if exists "Members can view trip membership" on public.trip_members;
create policy "Members can view trip membership" on public.trip_members for select
  using (public.is_trip_member(trip_id, auth.uid()));
drop policy if exists "Users can join trips" on public.trip_members;
drop policy if exists "Creators can add themselves" on public.trip_members;
create policy "Creators can add themselves" on public.trip_members for insert
  with check (
    auth.uid() = user_id and role = 'creator' and
    exists (select 1 from public.trips t where t.id = trip_id and t.creator_id = auth.uid())
  );
drop policy if exists "Creators can remove members" on public.trip_members;
create policy "Creators can remove members" on public.trip_members for delete
  using (
    user_id = auth.uid() or
    exists (select 1 from public.trips t where t.id = trip_id and t.creator_id = auth.uid())
  );

-- Packing items: trip members can CRUD
drop policy if exists "Trip members can view packing items" on public.packing_items;
create policy "Trip members can view packing items" on public.packing_items for select
  using (public.is_trip_member(trip_id, auth.uid()));
drop policy if exists "Trip members can add packing items" on public.packing_items;
create policy "Trip members can add packing items" on public.packing_items for insert
  with check (public.is_trip_member(trip_id, auth.uid()));
drop policy if exists "Trip members can update packing items" on public.packing_items;
create policy "Trip members can update packing items" on public.packing_items for update
  using (public.is_trip_member(trip_id, auth.uid()));
drop policy if exists "Creators can delete packing items" on public.packing_items;
create policy "Creators can delete packing items" on public.packing_items for delete
  using (exists (select 1 from public.trips t where t.id = trip_id and t.creator_id = auth.uid()));

-- Item claims
drop policy if exists "Trip members can view claims" on public.item_claims;
create policy "Trip members can view claims" on public.item_claims for select
  using (public.is_trip_member(trip_id, auth.uid()));
drop policy if exists "Users can manage own claims" on public.item_claims;
create policy "Users can manage own claims" on public.item_claims for insert
  with check (auth.uid() = user_id);
drop policy if exists "Users can update own claims" on public.item_claims;
create policy "Users can update own claims" on public.item_claims for update
  using (auth.uid() = user_id);
drop policy if exists "Users can delete own claims" on public.item_claims;
create policy "Users can delete own claims" on public.item_claims for delete
  using (auth.uid() = user_id);

-- Messages
drop policy if exists "Trip members can view messages" on public.messages;
create policy "Trip members can view messages" on public.messages for select
  using (public.is_trip_member(trip_id, auth.uid()));
drop policy if exists "Trip members can send messages" on public.messages;
create policy "Trip members can send messages" on public.messages for insert
  with check (auth.uid() = user_id and public.is_trip_member(trip_id, auth.uid()));
drop policy if exists "Creators can pin messages" on public.messages;
create policy "Creators can pin messages" on public.messages for update
  using (exists (select 1 from public.trips t where t.id = trip_id and t.creator_id = auth.uid()));

-- Notifications
drop policy if exists "Users can view own notifications" on public.notifications;
create policy "Users can view own notifications" on public.notifications for select
  using (auth.uid() = user_id);
drop policy if exists "Users can update own notifications" on public.notifications;
create policy "Users can update own notifications" on public.notifications for update
  using (auth.uid() = user_id);

-- Weather cache
drop policy if exists "Trip members can view weather" on public.weather_cache;
create policy "Trip members can view weather" on public.weather_cache for select
  using (public.is_trip_member(trip_id, auth.uid()));

-- Push subscriptions
drop policy if exists "Users manage own subscriptions" on public.push_subscriptions;
create policy "Users manage own subscriptions" on public.push_subscriptions for all
  using (auth.uid() = user_id);

-- =================== FUNCTIONS ===================

-- Auto-create user profile on signup
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- Anonymous users arrive with a null email and no metadata, so every fallback
  -- below can be null/empty — coalesce to '' to satisfy the NOT NULL on `name`.
  -- The invitation form asks guests what to call them.
  insert into public.users (id, email, name, avatar_url)
  values (
    new.id,
    new.email,
    coalesce(
      nullif(new.raw_user_meta_data->>'full_name', ''),
      nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
      ''
    ),
    new.raw_user_meta_data->>'avatar_url'
  )
  on conflict (id) do update set
    email = excluded.email,
    name = coalesce(excluded.name, public.users.name),
    avatar_url = coalesce(excluded.avatar_url, public.users.avatar_url);
  return new;
end;
$$;

-- Trigger for new user
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- Mirror auth.users.email changes into public.users.email so member lists
-- stay in sync when a user updates their email in Supabase Auth.
create or replace function public.handle_user_email_change()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.email is distinct from old.email then
    update public.users set email = new.email where id = new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists on_auth_user_email_changed on auth.users;
create trigger on_auth_user_email_changed
  after update of email on auth.users
  for each row execute procedure public.handle_user_email_change();

-- Invite-link preview: a security-definer function so unauthenticated
-- visitors can see a narrow projection of a trip by its invite code,
-- without a permissive SELECT policy on `trips` that would leak every row.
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

-- Drop the previous permissive policy if it exists (it allowed SELECT on
-- every trip row to every caller, intended only as an invite-code lookup).
drop policy if exists "Anyone can look up trip by invite code" on public.trips;

-- Realtime: enable for chat and claims (idempotent — skip if already added)
do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'messages') then
    alter publication supabase_realtime add table public.messages;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'item_claims') then
    alter publication supabase_realtime add table public.item_claims;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'trip_members') then
    alter publication supabase_realtime add table public.trip_members;
  end if;
end $$;

-- =================== MIGRATION: Item categories ===================
-- Adds item_type and scaled_multiplier to packing_items.
-- Run these on existing databases.

alter table public.packing_items
  add column if not exists item_type text not null default 'group'
    check (item_type in ('group', 'personal', 'scaled'));

alter table public.packing_items
  add column if not exists scaled_multiplier text
    check (scaled_multiplier is null or scaled_multiplier in ('per_person', 'per_night', 'per_person_per_night'));

-- =================== MIGRATION: Claim notes ===================
-- Adds an optional, length-capped note to item_claims. No RLS change needed
-- (see comment on the item_claims table). Run on existing databases.

alter table public.item_claims
  add column if not exists note text
    check (note is null or char_length(note) <= 280);

-- =================== MIGRATION: Priority override ===================
-- Per-trip priority override for a packing item. When null, the UI falls back to
-- the item's weather-derived `weather_highlight`. Stored in that same vocabulary
-- (red/yellow/grey) so the effective value feeds the existing badge, sort order,
-- and row colour directly. Run on existing databases.

alter table public.packing_items
  add column if not exists priority_override text
    check (priority_override is null or priority_override in ('red', 'yellow', 'grey'));

-- Owner-only write, enforced server-side. The packing_items UPDATE policy lets
-- any trip member update a row, and RLS can't gate a single column, so the
-- priority override is funnelled through this SECURITY DEFINER function which
-- verifies the caller is the trip creator. The UI calls this RPC (never a direct
-- UPDATE of priority_override). Passing null clears the override.
create or replace function public.set_item_priority_override(p_item_id uuid, p_priority text)
returns void
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  v_trip_id uuid;
  v_creator uuid;
begin
  if uid is null then
    raise exception 'not authenticated';
  end if;
  if p_priority is not null and p_priority not in ('red', 'yellow', 'grey') then
    raise exception 'invalid priority';
  end if;

  select pi.trip_id, t.creator_id
    into v_trip_id, v_creator
    from public.packing_items pi
    join public.trips t on t.id = pi.trip_id
    where pi.id = p_item_id;

  if v_trip_id is null then
    raise exception 'item not found';
  end if;
  if v_creator is distinct from uid then
    raise exception 'only the trip owner can change item priority';
  end if;

  update public.packing_items
    set priority_override = p_priority
    where id = p_item_id;
end;
$$;
revoke all on function public.set_item_priority_override(uuid, text) from public;
grant execute on function public.set_item_priority_override(uuid, text) to authenticated;

-- True column-level enforcement. The packing_items UPDATE policy allows ANY trip
-- member to update a row, and RLS cannot restrict a single column — so without
-- this guard a member could change priority_override via a direct UPDATE,
-- bypassing the owner-only RPC above. This trigger rejects any change to
-- priority_override unless the caller is the trip creator. auth.uid() resolves to
-- the real caller even inside the SECURITY DEFINER RPC (it reads the request JWT),
-- so the owner's legitimate writes pass. Other columns are unaffected.
create or replace function public.enforce_priority_override_owner()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.priority_override is distinct from old.priority_override then
    if not exists (
      select 1 from public.trips t
      where t.id = new.trip_id and t.creator_id = auth.uid()
    ) then
      raise exception 'only the trip owner can change item priority';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_enforce_priority_override_owner on public.packing_items;
create trigger trg_enforce_priority_override_owner
  before update on public.packing_items
  for each row execute procedure public.enforce_priority_override_owner();

-- Packing refresh: run this section on existing databases before deploying the app.
-- Legacy quantities have no recorded baseline, so retain them as manual overrides.
alter table public.packing_items add column if not exists generated_quantity integer;
alter table public.packing_items add column if not exists generated_key text;
create unique index if not exists packing_items_generated_key_unique
  on public.packing_items(trip_id, generated_key) where generated_key is not null;

create or replace function public.reconcile_trip_packing(
  p_trip_id uuid, p_lat double precision, p_lng double precision,
  p_start_date date, p_end_date date, p_items jsonb
) returns void language plpgsql security invoker set search_path = '' as $$
declare
  item jsonb;
  existing_id uuid;
begin
  if auth.uid() is null or not public.is_trip_member(p_trip_id, auth.uid()) then
    raise exception 'not a trip member';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_trip_id::text, 0));
  if not exists (select 1 from public.trips t where t.id = p_trip_id
    and t.lat = p_lat and t.lng = p_lng and t.start_date = p_start_date and t.end_date = p_end_date) then
    raise exception 'trip changed during refresh; please retry';
  end if;
  for item in select value from pg_catalog.jsonb_array_elements(p_items) loop
    select id into existing_id from public.packing_items
      where trip_id = p_trip_id and not is_custom
        and (generated_key = item->>'generated_key' or
          (generated_key is null and category = item->>'category' and name = item->>'name'))
      order by created_at, id limit 1;
    if existing_id is null then
      insert into public.packing_items (trip_id, category, name, quantity, generated_quantity, generated_key,
        is_custom, item_type, scaled_multiplier, weather_highlight, highlight_reason)
      values (p_trip_id, item->>'category', item->>'name', (item->>'quantity')::integer,
        (item->>'quantity')::integer, item->>'generated_key', false, item->>'item_type', item->>'scaled_multiplier',
        item->>'weather_highlight', item->>'highlight_reason');
    else
      update public.packing_items set
        generated_key = item->>'generated_key',
        quantity = case when generated_quantity is not null and quantity = generated_quantity
          then (item->>'quantity')::integer else quantity end,
        -- Once a manual change is detected, keep the baseline null so a later
        -- refresh cannot accidentally overwrite that override.
        generated_quantity = case when generated_quantity is null or quantity <> generated_quantity
          then null else (item->>'quantity')::integer end,
        weather_highlight = item->>'weather_highlight', highlight_reason = item->>'highlight_reason'
      where id = existing_id;
    end if;
  end loop;
end;
$$;
revoke all on function public.reconcile_trip_packing(uuid, double precision, double precision, date, date, jsonb) from public, anon;
grant execute on function public.reconcile_trip_packing(uuid, double precision, double precision, date, date, jsonb) to authenticated;

-- Members may cache weather only for trips they can access.
drop policy if exists "Trip members can cache weather" on public.weather_cache;
create policy "Trip members can cache weather" on public.weather_cache for insert
  with check (public.is_trip_member(trip_id, auth.uid()));
drop policy if exists "Trip members can update weather cache" on public.weather_cache;
create policy "Trip members can update weather cache" on public.weather_cache for update
  using (public.is_trip_member(trip_id, auth.uid()))
  with check (public.is_trip_member(trip_id, auth.uid()));
