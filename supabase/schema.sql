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

-- Members may cache weather only for trips they can access.
drop policy if exists "Trip members can cache weather" on public.weather_cache;
create policy "Trip members can cache weather" on public.weather_cache for insert
  with check (public.is_trip_member(trip_id, auth.uid()));
drop policy if exists "Trip members can update weather cache" on public.weather_cache;
create policy "Trip members can update weather cache" on public.weather_cache for update
  using (public.is_trip_member(trip_id, auth.uid()))
  with check (public.is_trip_member(trip_id, auth.uid()));

-- Preserve legacy manual quantities; only tracked generated quantities can rescale.
alter table public.packing_items add column if not exists base_quantity integer;
alter table public.packing_items add column if not exists quantity_override integer;
update public.packing_items set quantity_override = quantity where quantity_override is null and base_quantity is null and (generated_quantity is null or quantity <> generated_quantity);
-- Seed the scaled templates shipped before base_quantity was recorded.
update public.packing_items set base_quantity = case
  when generated_key in ('c8cc13706624f70b', '541ff5168695af22') then 2 else 1 end
where not is_custom and base_quantity is null and generated_key in (
  'c8cc13706624f70b','6c5fea52db234735','ecc62bb47ac889df','07e9e54001afd158',
  'd7fe4f68fd5c3c8c','e475f18e649b04a1','f63ab393bb142e08','53373b38fa06b808',
  '541ff5168695af22','b3967333f60759e6'
);
-- Serialize claim writes with departures even when a writer saw an older RLS snapshot.
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid='public.item_claims'::regclass and conname='claims_membership_fk') then
    alter table public.item_claims add constraint claims_membership_fk foreign key(trip_id,user_id)
      references public.trip_members(trip_id,user_id) on delete cascade not valid;
  end if;
end $$;
create unique index if not exists packing_items_id_trip_unique on public.packing_items(id, trip_id);
-- Reject inconsistent new writes without deleting historical records.
do $$ begin if not exists(select 1 from pg_constraint where conrelid='public.item_claims'::regclass and conname='claims_item_trip_fk') then alter table public.item_claims add constraint claims_item_trip_fk foreign key(item_id, trip_id) references public.packing_items(id, trip_id) on delete cascade not valid; end if; end $$;
do $$ begin if not exists(select 1 from pg_constraint where conrelid='public.item_claims'::regclass and conname='claims_positive_quantity') then alter table public.item_claims add constraint claims_positive_quantity check(quantity_claimed > 0) not valid; end if; end $$;
do $$ begin if not exists(select 1 from pg_constraint where conrelid='public.packing_items'::regclass and conname='packing_positive_quantity') then alter table public.packing_items add constraint packing_positive_quantity check(quantity > 0) not valid; end if; end $$;
-- Retain pre-existing inconsistent commitments outside the live coverage tally.
-- This table has no client privileges and is available for operator review.
create table if not exists public.invalid_claims_archive (
  claim_id uuid primary key,
  original_row jsonb not null,
  archived_at timestamptz not null default now()
);
alter table public.invalid_claims_archive enable row level security;
revoke all on public.invalid_claims_archive from public, anon, authenticated;
with invalid as (
  delete from public.item_claims c
  where not exists (select 1 from public.trip_members m where (m.trip_id,m.user_id)=(c.trip_id,c.user_id))
     or not exists (select 1 from public.packing_items i where (i.id,i.trip_id)=(c.item_id,c.trip_id))
  returning c.*
)
insert into public.invalid_claims_archive(claim_id, original_row)
select id, to_jsonb(invalid) from invalid;
alter table public.item_claims validate constraint claims_item_trip_fk;
alter table public.item_claims validate constraint claims_membership_fk;

drop policy if exists "Users can manage own claims" on public.item_claims;
create policy "Users can manage own claims" on public.item_claims for insert to authenticated with check(auth.uid() = user_id and public.is_trip_member(trip_id, auth.uid()));
drop policy if exists "Users can update own claims" on public.item_claims;
create policy "Users can update own claims" on public.item_claims for update to authenticated using(auth.uid() = user_id and public.is_trip_member(trip_id, auth.uid())) with check(auth.uid() = user_id and public.is_trip_member(trip_id, auth.uid()));
drop policy if exists "Users can delete own claims" on public.item_claims;
create policy "Users can delete own claims" on public.item_claims for delete to authenticated using(auth.uid() = user_id and public.is_trip_member(trip_id, auth.uid()));

create or replace function public.guard_message_write() returns trigger language plpgsql set search_path = '' as $$
begin
 if TG_OP = 'INSERT' then
   if new.pinned and not exists(select 1 from public.trips where id=new.trip_id and creator_id=auth.uid()) then raise exception 'Only organisers can pin messages'; end if;
 elsif new.id is distinct from old.id or new.trip_id is distinct from old.trip_id or new.user_id is distinct from old.user_id or new.content is distinct from old.content or new.created_at is distinct from old.created_at then
   raise exception 'Only message pin status can change';
 end if;
 return new;
end $$;
drop trigger if exists guard_message_write on public.messages;
create trigger guard_message_write before insert or update on public.messages for each row execute function public.guard_message_write();
create or replace function public.guard_packing_identity() returns trigger language plpgsql security definer set search_path = '' as $$
declare
  nights integer;
  members integer;
begin
 if tg_op = 'UPDATE' and (new.item_type, new.scaled_multiplier) is distinct from (old.item_type, old.scaled_multiplier) then
   if not exists (select 1 from public.trips where id=new.trip_id and creator_id=auth.uid()) then
     raise exception 'Only organisers can change item types';
   end if;
 elsif tg_op = 'UPDATE' then
   if new.id is distinct from old.id or new.trip_id is distinct from old.trip_id then
     raise exception 'Packing identity is immutable';
   end if;
   return new;
 end if;
 if new.is_custom and new.item_type='scaled' and new.base_quantity is null then
   new.base_quantity := 1;
 end if;
 if new.base_quantity is not null then
   select greatest(1,end_date-start_date) into nights from public.trips where id=new.trip_id for update;
   select greatest(1,count(*)) into members from public.trip_members where trip_id=new.trip_id;
   new.generated_quantity := new.base_quantity * case new.scaled_multiplier
     when 'per_person' then members when 'per_night' then nights
     when 'per_person_per_night' then members*nights else 1 end;
   new.quantity := coalesce(new.quantity_override, new.generated_quantity);
 end if;
 if TG_OP='UPDATE' and (new.id is distinct from old.id or new.trip_id is distinct from old.trip_id) then raise exception 'Packing identity is immutable'; end if;
 if TG_OP='INSERT' and new.priority_override is not null and not exists(select 1 from public.trips where id=new.trip_id and creator_id=auth.uid()) then raise exception 'Only organisers can override priority'; end if;
 return new;
end $$;
drop trigger if exists guard_packing_identity on public.packing_items;
create trigger guard_packing_identity before insert or update on public.packing_items for each row execute function public.guard_packing_identity();

create or replace function public.rescale_trip_packing(p_trip uuid) returns void language plpgsql security definer set search_path='' as $$
declare members integer; nights integer;
begin
 select greatest(1,end_date-start_date) into nights from public.trips where id=p_trip for update;
 select greatest(1,count(*))::integer into members from public.trip_members where trip_id=p_trip;
 update public.packing_items set generated_quantity=base_quantity * case scaled_multiplier when 'per_person' then members when 'per_night' then nights when 'per_person_per_night' then members*nights else 1 end,
 quantity=coalesce(quantity_override,base_quantity * case scaled_multiplier when 'per_person' then members when 'per_night' then nights when 'per_person_per_night' then members*nights else 1 end)
 where trip_id=p_trip and base_quantity is not null;
end $$;
revoke all on function public.rescale_trip_packing(uuid) from public,anon,authenticated;
create or replace function public.membership_packing_change() returns trigger language plpgsql security definer set search_path='' as $$
declare tid uuid;
begin
 tid:=case when TG_OP='DELETE' then old.trip_id else new.trip_id end;
 perform 1 from public.trips where id=tid for update;
 if TG_WHEN='BEFORE' then
   if TG_OP='DELETE' and exists(select 1 from public.trips where id=tid and creator_id=old.user_id) then raise exception 'Organiser cannot leave their trip'; end if;
 else

   perform public.rescale_trip_packing(tid);
 end if;
 return case when TG_OP='DELETE' then old else new end;
end $$;
drop trigger if exists membership_lock on public.trip_members;
create trigger membership_lock before insert or delete on public.trip_members for each row execute function public.membership_packing_change();
drop trigger if exists membership_rescale on public.trip_members;
create trigger membership_rescale after insert or delete on public.trip_members for each row execute function public.membership_packing_change();
create or replace function public.set_item_quantity_override(p_item_id uuid,p_quantity integer) returns void language plpgsql security definer set search_path='' as $$
declare tid uuid;
begin
 select trip_id into tid from public.packing_items where id=p_item_id;
 perform 1 from public.trips where id=tid for update;
 if auth.uid() is null or not public.is_trip_member(tid,auth.uid()) then raise exception 'Not a trip member'; end if;
 if not exists (select 1 from public.trips where id=tid and creator_id=auth.uid()) then
   raise exception 'Only organisers can change quantities';
 end if;
 if p_quantity is not null and p_quantity<1 then raise exception 'Quantity must be positive'; end if;
 update public.packing_items set quantity_override=p_quantity,quantity=coalesce(p_quantity,generated_quantity,quantity) where id=p_item_id;
 if not found then raise exception 'Packing item not found'; end if;
 perform public.rescale_trip_packing(tid);
end $$;
revoke all on function public.set_item_quantity_override(uuid,integer) from public,anon;
grant execute on function public.set_item_quantity_override(uuid,integer) to authenticated;

create or replace function public.reconcile_trip_packing(
  p_trip_id uuid, p_lat double precision, p_lng double precision,
  p_start_date date, p_end_date date, p_items jsonb
) returns void language plpgsql security definer set search_path = '' as $$
declare
  item jsonb;
  existing_id uuid;
begin
  perform 1 from public.trips where id=p_trip_id for update;
  if auth.uid() is null or not public.is_trip_member(p_trip_id, auth.uid()) then
    raise exception 'not a trip member';
  end if;
  if not exists (select 1 from public.trips t where t.id = p_trip_id
    and t.lat = p_lat and t.lng = p_lng and t.start_date = p_start_date and t.end_date = p_end_date) then
    raise exception 'trip changed during refresh; please retry';
  end if;
  for item in select value from pg_catalog.jsonb_array_elements(p_items) loop
    if coalesce((item->>'base_quantity')::integer,0) not between 1 and 1000 then
      raise exception 'Invalid template base quantity';
    end if;
    select id into existing_id from public.packing_items
      where trip_id = p_trip_id and not is_custom
        and (generated_key = item->>'generated_key' or
          (generated_key is null and category = item->>'category' and name = item->>'name'))
      order by created_at, id limit 1;
    if existing_id is null then
      insert into public.packing_items (trip_id, category, name, quantity, generated_quantity, generated_key,
        base_quantity, is_custom, item_type, scaled_multiplier, weather_highlight, highlight_reason)
      values (p_trip_id, item->>'category', item->>'name', (item->>'quantity')::integer,
        (item->>'quantity')::integer, item->>'generated_key', (item->>'base_quantity')::integer, false, item->>'item_type', item->>'scaled_multiplier',
        item->>'weather_highlight', item->>'highlight_reason');
    else
      update public.packing_items set
        generated_key = item->>'generated_key',
        base_quantity = (item->>'base_quantity')::integer,
        weather_highlight = item->>'weather_highlight', highlight_reason = item->>'highlight_reason'
      where id = existing_id;
    end if;
  end loop;
  perform public.rescale_trip_packing(p_trip_id);
end;
$$;
revoke all on function public.reconcile_trip_packing(uuid, double precision, double precision, date, date, jsonb) from public, anon;
grant execute on function public.reconcile_trip_packing(uuid, double precision, double precision, date, date, jsonb) to authenticated;


-- Realtime subscriptions require publication membership on upgraded databases too.
do $$ declare tbl text; begin
 foreach tbl in array array['packing_items','notifications'] loop
 if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename=tbl) then
 execute format('alter publication supabase_realtime add table public.%I',tbl);
 end if;
 end loop;
end $$;

-- Only the reconciliation functions write generated quantities. An explicit
-- quantity edit is recorded separately even if it matches today's suggestion.
revoke insert on public.packing_items from public, anon, authenticated;
grant insert (trip_id, category, name, quantity, is_custom, item_type, scaled_multiplier,
  weather_highlight, highlight_reason, priority_override) on public.packing_items to authenticated;
revoke update on public.packing_items from public, anon, authenticated;
grant update (category, name, item_type, scaled_multiplier, priority_override) on public.packing_items to authenticated;
revoke update on public.messages from public, anon, authenticated;
grant update (pinned) on public.messages to authenticated;

do $$ declare t uuid; begin
  for t in select distinct trip_id from public.packing_items where base_quantity is not null loop
    perform public.rescale_trip_packing(t);
  end loop;
end $$;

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
  if not found then raise exception 'Profile not found'; end if;
end;
$$;
revoke all on function public.update_my_profile(text, text) from public;
grant execute on function public.update_my_profile(text, text) to authenticated;

-- A browser endpoint belongs to exactly one account. If legacy records conflict,
-- retain the newest registration. Keep malformed legacy data inert.
alter table public.push_subscriptions add column if not exists endpoint text
  generated always as (case when octet_length(subscription->>'endpoint') <= 2048
    then subscription->>'endpoint' end) stored;
with ranked as (
  select id, row_number() over (partition by endpoint order by created_at desc nulls last, id) as rn
  from public.push_subscriptions where endpoint is not null
)
delete from public.push_subscriptions where id in (select id from ranked where rn > 1);
create unique index if not exists push_subscription_endpoint on public.push_subscriptions(endpoint);
drop policy if exists "Users manage own subscriptions" on public.push_subscriptions;
revoke all on public.push_subscriptions from public, anon, authenticated;
grant select,insert,update,delete on public.push_subscriptions to service_role;

-- The in-app notification is also the durable event-recipient outbox row.
alter table public.notifications
  add column if not exists event_id uuid,
  add column if not exists actor_id uuid,
  add column if not exists claimed_at timestamptz;
create unique index if not exists notification_event_recipient
  on public.notifications(type, event_id, user_id);
create index if not exists notification_pending on public.notifications(created_at)
  where event_id is not null and claimed_at is null;
revoke update on public.notifications from public, anon, authenticated;
grant update(read) on public.notifications to authenticated;

create table if not exists public.notification_limits (
  actor_id uuid references public.users on delete cascade,
  trip_id uuid references public.trips on delete cascade,
  bucket timestamptz not null,
  events integer not null,
  primary key (actor_id, trip_id)
);
alter table public.notification_limits enable row level security;
revoke all on public.notification_limits from public, anon, authenticated;

create or replace function public.enqueue_trip_notification()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  kind text;
  preview text;
  event_count integer;
begin
  if tg_table_name = 'trip_members' then
    if new.role = 'creator' then return new; end if;
    kind := 'join';
    select coalesce(nullif(trim(name), ''), 'Someone') || ' joined the trip.'
      into preview from public.users where id = new.user_id;
  else
    kind := 'message';
    preview := left(new.content, 140);
  end if;

  -- Serialize the per-user, per-trip minute budget, including concurrent events.
  insert into public.notification_limits as limits (actor_id, trip_id, bucket, events)
    values (new.user_id, new.trip_id, date_trunc('minute', clock_timestamp()), 1)
    on conflict (actor_id, trip_id) do update set
      events = case when limits.bucket = excluded.bucket then limits.events + 1 else 1 end,
      bucket = excluded.bucket
    returning events into event_count;
  if event_count > 20 then return new; end if;

  insert into public.notifications(user_id,trip_id,type,event_id,actor_id,message)
    select tm.user_id, new.trip_id, kind, new.id, new.user_id, preview
    from public.trip_members tm where tm.trip_id = new.trip_id and tm.user_id <> new.user_id
    on conflict (type,event_id,user_id) do nothing;
  return new;
end $$;
revoke all on function public.enqueue_trip_notification() from public, anon, authenticated;
drop trigger if exists notify_join on public.trip_members;
create trigger notify_join after insert on public.trip_members
  for each row execute function public.enqueue_trip_notification();
drop trigger if exists notify_message on public.messages;
create trigger notify_message after insert on public.messages
  for each row execute function public.enqueue_trip_notification();

-- Claim before external I/O. Web Push has no exactly-once protocol. Do not retry
-- ambiguous sends, which could deliver duplicates. In-app records survive failure.
create or replace function public.claim_push_deliveries(
  p_event_id uuid, p_kind text, p_actor_id uuid, p_trip_id uuid
) returns table(subscription_id uuid, recipient_id uuid, subscription jsonb, trip_id uuid, kind text)
language sql security definer set search_path = '' as $$
  with pending as (
    select n.id from public.notifications n
    where n.event_id is not null and n.claimed_at is null
      and n.created_at > now() - interval '1 day'
      and (p_event_id is null or (n.event_id = p_event_id and n.type = p_kind
        and n.actor_id = p_actor_id and n.trip_id = p_trip_id))
    order by n.created_at, n.id limit 100 for update skip locked
  ), claimed as (
    update public.notifications n set claimed_at = clock_timestamp()
    from pending where n.id = pending.id
    returning n.user_id, n.trip_id, n.type, n.actor_id
  )
  select s.id, c.user_id, s.subscription, c.trip_id, c.type
  from claimed c join public.push_subscriptions s on s.user_id = c.user_id
  where public.is_trip_member(c.trip_id, c.user_id) and public.is_trip_member(c.trip_id, c.actor_id)
$$;
revoke all on function public.claim_push_deliveries(uuid,text,uuid,uuid) from public, anon, authenticated;
grant execute on function public.claim_push_deliveries(uuid,text,uuid,uuid) to service_role;
