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
