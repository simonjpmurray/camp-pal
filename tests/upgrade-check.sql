\set ON_ERROR_STOP on
do $$ begin
  if not exists(
    select 1 from public.trips t
    join public.trip_members m on m.trip_id=t.id and m.user_id=t.creator_id
    join public.item_claims c using (trip_id,user_id)
    join public.packing_items i on c.item_id=i.id
    join public.users u on u.id=m.user_id
    where t.invite_code='legacy' and u.id='00000000-0000-4000-8000-000000000401'
      and u.email is null and c.note='Legacy claim' and i.quantity=4 and i.quantity_override=4
  ) then raise exception 'Lost legacy trip, guest, membership, claim, or override'; end if;
  if exists(select from public.item_claims where note='Departed claim')
    or not exists(select from public.invalid_claims_archive where original_row->>'note'='Departed claim')
    then raise exception 'Departed member claim was not archived'; end if;
end $$;
