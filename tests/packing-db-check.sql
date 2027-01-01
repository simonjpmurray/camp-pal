\set ON_ERROR_STOP on
select public.reconcile_trip_packing('20000000-0000-0000-0000-000000000001', 51, -9, '2026-07-01', '2026-07-03', '[{"generated_key":"lantern","category":"Camp Comfort","name":"Lantern","base_quantity":1,"quantity":3,"item_type":"group","scaled_multiplier":null,"weather_highlight":"yellow","highlight_reason":null}]');
insert into public.item_claims(item_id,trip_id,user_id,note,quantity_claimed) select id, trip_id, '10000000-0000-0000-0000-000000000001', 'My note', 1 from public.packing_items where name='Lantern';
set local request.jwt.claims='{"sub":"10000000-0000-0000-0000-000000000002","is_anonymous":true}';
insert into public.item_claims(item_id,trip_id,user_id,quantity_claimed) select id, trip_id, '10000000-0000-0000-0000-000000000002', 1 from public.packing_items where name='Lantern';
set local request.jwt.claims='{"sub":"10000000-0000-0000-0000-000000000001","is_anonymous":false}';
insert into public.packing_items(trip_id,category,name,quantity,is_custom,item_type,weather_highlight) values ('20000000-0000-0000-0000-000000000001','Extras','Custom gear',1,true,'group','grey');
create temporary table original_item as select id from public.packing_items where name='Lantern';
update public.trips set description='After' where id='20000000-0000-0000-0000-000000000001';
do $$ begin if (select count(*) from public.item_claims) <> 2 then raise exception 'description edit lost claims'; end if; end $$;
select public.set_item_quantity_override(id,5) from public.packing_items where name='Lantern';
update public.packing_items set priority_override='red' where name='Lantern';
update public.trips set end_date='2026-07-04' where id='20000000-0000-0000-0000-000000000001';
select public.reconcile_trip_packing('20000000-0000-0000-0000-000000000001', 51, -9, '2026-07-01', '2026-07-04', '[{"generated_key":"lantern","category":"Camp Comfort","name":"Lantern","base_quantity":1,"quantity":5,"item_type":"group","scaled_multiplier":null,"weather_highlight":"grey","highlight_reason":null}]');
select public.reconcile_trip_packing('20000000-0000-0000-0000-000000000001', 51, -9, '2026-07-01', '2026-07-04', '[{"generated_key":"lantern","category":"Camp Comfort","name":"Lantern","base_quantity":1,"quantity":8,"item_type":"group","scaled_multiplier":null,"weather_highlight":"grey","highlight_reason":null}]');
do $$ begin
  if not exists (select 1 from public.packing_items where id=(select id from original_item)) then raise exception 'item identity changed'; end if;
  if (select count(*) from public.item_claims) <> 2 then raise exception 'claims lost'; end if;
  if not exists (select 1 from public.item_claims where note = 'My note') then raise exception 'note lost'; end if;
  if not exists (select 1 from public.packing_items where name='Lantern' and quantity=5 and priority_override='red') then raise exception 'manual override lost'; end if;
  if not exists (select 1 from public.packing_items where name='Custom gear' and is_custom) then raise exception 'custom item lost'; end if;
  if (select count(*) from public.packing_items where name='Lantern') <> 1 then raise exception 'duplicate generated item'; end if;
end $$;
rollback;
