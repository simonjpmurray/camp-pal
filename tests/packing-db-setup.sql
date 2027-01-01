\set ON_ERROR_STOP on
begin;
insert into auth.users(id,is_anonymous) values
 ('10000000-0000-0000-0000-000000000001',false),
 ('10000000-0000-0000-0000-000000000002',true);
insert into public.trips(id,name,location_name,lat,lng,start_date,end_date,invite_code,creator_id)
values ('20000000-0000-0000-0000-000000000001','Test','Lake',51,-9,'2026-07-01','2026-07-03','packing-test','10000000-0000-0000-0000-000000000001');
insert into public.trip_members(trip_id,user_id,role) values
 ('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','creator'),
 ('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002','member');
set local role authenticated;
set local request.jwt.claims='{"sub":"10000000-0000-0000-0000-000000000001","is_anonymous":false}';
