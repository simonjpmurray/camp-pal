-- Restrict new trips only. Existing guest organisers keep access to their trips.
drop policy if exists "Authenticated users can create trips" on public.trips;
drop policy if exists "Permanent users can create trips" on public.trips;
create policy "Permanent users can create trips" on public.trips for insert
  to authenticated
  with check (
    (select auth.uid()) = creator_id
    and ((select auth.jwt()) ->> 'is_anonymous') = 'false'
  );
