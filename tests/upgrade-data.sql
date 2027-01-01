\set ON_ERROR_STOP on
insert into auth.users(id,is_anonymous) values ('00000000-0000-4000-8000-000000000401',true);
insert into public.trips(id,name,location_name,lat,lng,start_date,end_date,invite_code,creator_id)
values ('00000000-0000-4000-8000-000000000411','Legacy','Camp',1,1,current_date,current_date,'legacy','00000000-0000-4000-8000-000000000401');
insert into public.trip_members(trip_id,user_id,role) select id,creator_id,'creator' from public.trips;
insert into public.packing_items(trip_id,category,name,quantity,generated_quantity,generated_key,item_type,scaled_multiplier)
select id,'Kitchen','Mugs',4,1,'07e9e54001afd158','scaled','per_person' from public.trips;
insert into public.item_claims(item_id,trip_id,user_id,note)
select id,trip_id,'00000000-0000-4000-8000-000000000401','Legacy claim' from public.packing_items;

insert into auth.users(id,is_anonymous) values ('00000000-0000-4000-8000-000000000402',false);
insert into public.item_claims(item_id,trip_id,user_id,note)
select id,trip_id,'00000000-0000-4000-8000-000000000402','Departed claim' from public.packing_items;
