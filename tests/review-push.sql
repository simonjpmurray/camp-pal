\set ON_ERROR_STOP on
begin;
do $$
declare
  owner_id uuid := gen_random_uuid();
  guest_id uuid := gen_random_uuid();
  tid uuid := gen_random_uuid();
  mid uuid := gen_random_uuid();
  eid uuid := gen_random_uuid();
begin
  insert into auth.users(id,is_anonymous) values(owner_id,false),(guest_id,true);
  insert into public.trips(id,name,location_name,lat,lng,start_date,end_date,invite_code,creator_id)
    values(tid,'Test','Lake',1,1,current_date,current_date,'review-push',owner_id);
  insert into public.trip_members(trip_id,user_id,role) values(tid,owner_id,'creator');
  insert into public.push_subscriptions(user_id,subscription) values
    (owner_id,'{"endpoint":"https://fcm.googleapis.com/a"}'),
    (owner_id,'{"endpoint":"https://fcm.googleapis.com/b"}');
  insert into public.push_subscriptions(user_id,subscription) values(owner_id,'{"endpoint":"https://fcm.googleapis.com/a"}')
    on conflict(endpoint) do update set user_id=excluded.user_id;
  insert into public.trip_members(id,trip_id,user_id) values(mid,tid,guest_id);
  if (select count(*) from public.claim_push_deliveries(mid,'join',guest_id,tid)) <> 2 then
    raise exception 'Expected one push per device'; end if;
  if exists(select from public.claim_push_deliveries(mid,'join',guest_id,tid)) then
    raise exception 'Join replayed'; end if;
  insert into public.push_subscriptions(user_id,subscription) values(guest_id,'{"endpoint":"https://fcm.googleapis.com/a"}')
    on conflict(endpoint) do update set user_id=excluded.user_id;
  insert into public.messages(id,trip_id,user_id,content) values(eid,tid,guest_id,'test');
  if (select count(*) from public.claim_push_deliveries(eid,'message',guest_id,tid)
      where recipient_id=owner_id and subscription->>'endpoint'='https://fcm.googleapis.com/b') <> 1 then
    raise exception 'Device reassignment failed'; end if;
  if exists(select from public.claim_push_deliveries(eid,'message',guest_id,tid)) then
    raise exception 'Message replayed'; end if;
  if (select count(*) from public.notifications where trip_id=tid) <> 2 then
    raise exception 'Duplicate notification'; end if;
  insert into public.messages(trip_id,user_id,content) select tid,guest_id,'limit' from generate_series(1,50);
  if (select count(*) from public.notifications where trip_id=tid) > 40 then
    raise exception 'Budget exceeded even allowing minute rollover'; end if;
  delete from public.trip_members where id=mid;
  if exists(select from public.claim_push_deliveries(null,null,null,null) where trip_id=tid) then
    raise exception 'Delivered after member left'; end if;
end $$;
set local role authenticated;
do $$ begin
  begin
    perform public.claim_push_deliveries(null,null,null,null);
    raise exception 'Authenticated role drained queue';
  exception when insufficient_privilege then null; end;
end $$;
rollback;
