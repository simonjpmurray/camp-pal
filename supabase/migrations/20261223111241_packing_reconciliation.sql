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
