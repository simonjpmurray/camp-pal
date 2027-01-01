\set ON_ERROR_STOP on
insert into auth.users(id,is_anonymous) values
 ('00000000-0000-4000-8000-000000000301',false),
 ('00000000-0000-4000-8000-000000000302',true),
 ('00000000-0000-4000-8000-000000000303',true);
insert into public.trips(id,name,location_name,lat,lng,start_date,end_date,invite_code,creator_id)
values ('00000000-0000-4000-8000-000000000311','Parallel','Lake',1,1,current_date,current_date+2,'concurrent','00000000-0000-4000-8000-000000000301');
insert into public.trip_members(trip_id,user_id,role) select id,creator_id,'creator' from public.trips where invite_code='concurrent';
set role authenticated;
set request.jwt.claims='{"sub":"00000000-0000-4000-8000-000000000301","is_anonymous":false}';
select public.reconcile_trip_packing('00000000-0000-4000-8000-000000000311',1,1,current_date,current_date+2,
 '[{"generated_key":"paper","category":"Hygiene","name":"Paper","quantity":20,"base_quantity":2,"item_type":"scaled","scaled_multiplier":"per_person","weather_highlight":"grey"},
   {"generated_key":"meal","category":"Food","name":"Meals","quantity":20,"base_quantity":1,"item_type":"scaled","scaled_multiplier":"per_person_per_night","weather_highlight":"grey"}]');
select public.set_item_quantity_override(id,2) from public.packing_items where generated_key='meal';
reset role;
select pg_create_logical_replication_slot('review_' || current_database(), 'pgoutput');
