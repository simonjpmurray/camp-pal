\set ON_ERROR_STOP on
begin;
insert into auth.users(id,is_anonymous) values ('00000000-0000-4000-8000-000000000201',false),('00000000-0000-4000-8000-000000000202',true),('00000000-0000-4000-8000-000000000203',false);
insert into public.trips(id,name,location_name,lat,lng,start_date,end_date,invite_code,creator_id) values ('00000000-0000-4000-8000-000000000211','Test','Lake',1,1,current_date,current_date,'review-test','00000000-0000-4000-8000-000000000201');
insert into public.trip_members(trip_id,user_id,role) values ('00000000-0000-4000-8000-000000000211','00000000-0000-4000-8000-000000000201','creator');
insert into public.packing_items(id,trip_id,category,name,quantity) values ('00000000-0000-4000-8000-000000000221','00000000-0000-4000-8000-000000000211','Extras','Test',1);
insert into public.trips(id,name,location_name,lat,lng,start_date,end_date,invite_code,creator_id)
values ('00000000-0000-4000-8000-000000000212','Other','Lake',1,1,current_date,current_date,'review-other','00000000-0000-4000-8000-000000000201');
set local role anon;
do $$ begin
  if exists(select from public.trips) then raise exception 'Anonymous read accepted'; end if;
  begin
    perform public.join_trip_by_invite('review-test');
    raise exception 'Unauthenticated join accepted';
  exception when insufficient_privilege then null; end;
end $$;
set local role authenticated;
set local request.jwt.claims='{"sub":"00000000-0000-4000-8000-000000000202","is_anonymous":true}';
do $$ begin
 begin
 insert into public.item_claims(item_id,trip_id,user_id) values ('00000000-0000-4000-8000-000000000221','00000000-0000-4000-8000-000000000211',auth.uid());
 raise exception 'Outsider claim accepted';
 exception when insufficient_privilege then null; end;
end $$;
select public.join_trip_by_invite('review-test');
insert into public.item_claims(item_id,trip_id,user_id) values ('00000000-0000-4000-8000-000000000221','00000000-0000-4000-8000-000000000211',auth.uid());
select public.join_trip_by_invite('review-other');
do $$
declare
  tid uuid := '00000000-0000-4000-8000-000000000211';
  other uuid := '00000000-0000-4000-8000-000000000212';
  item uuid := '00000000-0000-4000-8000-000000000221';
begin
  begin
    update public.item_claims set trip_id=other where item_id=item;
    raise exception 'Cross-trip claim update accepted';
  exception when foreign_key_violation then null; end;
  delete from public.item_claims where item_id=item;
  if not found then raise exception 'Member cannot unclaim'; end if;
  begin
    insert into public.item_claims(item_id,trip_id,user_id) values(item,other,auth.uid());
    raise exception 'Cross-trip claim insert accepted';
  exception when foreign_key_violation then null; end;
  insert into public.item_claims(item_id,trip_id,user_id) values(item,tid,auth.uid());
  update public.item_claims set quantity_claimed=2 where item_id=item;
  if not found then raise exception 'Member cannot edit claim'; end if;
  begin
    insert into public.messages(trip_id,user_id,pinned,content) values(tid,auth.uid(),true,'test');
    raise exception 'Member pinned on insert';
  exception when raise_exception then
    if sqlerrm <> 'Only organisers can pin messages' then raise; end if;
  end;
  insert into public.messages(trip_id,user_id,content) values(tid,auth.uid(),'Hello');
  update public.messages set pinned=true where trip_id=tid;
  if found then raise exception 'Member can pin'; end if;
  begin
    insert into public.packing_items(trip_id,category,name,priority_override) values(tid,'Gear','Boots','red');
    raise exception 'Member set priority on insert';
  exception when raise_exception then
    if sqlerrm <> 'Only organisers can override priority' then raise; end if;
  end;
  begin
    insert into public.packing_items(trip_id,category,name,base_quantity) values(tid,'Gear','Boots',2);
    raise exception 'Member set generated metadata';
  exception when insufficient_privilege then null; end;
  begin
    update public.packing_items set priority_override='yellow' where id=item;
    raise exception 'Member updated priority';
  exception when raise_exception then
    if sqlerrm <> 'only the trip owner can change item priority' then raise; end if;
  end;
end $$;
set local request.jwt.claims='{"sub":"00000000-0000-4000-8000-000000000201","is_anonymous":false}';
do $$ begin
  update public.messages set pinned=true where content='Hello';
  if not found then raise exception 'Organiser cannot pin'; end if;
  begin
    update public.messages set content='Changed', user_id=auth.uid() where content='Hello';
    raise exception 'Organiser rewrote message';
  exception when insufficient_privilege then null; end;
end $$;
set local request.jwt.claims='{"sub":"00000000-0000-4000-8000-000000000202","is_anonymous":true}';
do $$ begin
  begin
    perform public.set_item_quantity_override('00000000-0000-4000-8000-000000000221',1);
    raise exception 'Guest changed quantity';
  exception when raise_exception then
    if sqlerrm <> 'Only organisers can change quantities' then raise; end if;
  end;
  begin
    update public.packing_items set item_type='personal' where id='00000000-0000-4000-8000-000000000221';
    raise exception 'Guest changed type';
  exception when raise_exception then
    if sqlerrm <> 'Only organisers can change item types' then raise; end if;
  end;
  insert into public.packing_items(trip_id,category,name,is_custom,item_type,scaled_multiplier)
  values ('00000000-0000-4000-8000-000000000211','Gear','Custom cups',true,'scaled','per_person');
  if not exists (select from public.packing_items where name='Custom cups' and quantity=2) then
    raise exception 'Custom scaling failed';
  end if;
end $$;
delete from public.trip_members where trip_id='00000000-0000-4000-8000-000000000211' and user_id=auth.uid();
do $$ begin
  begin
    insert into public.item_claims(item_id,trip_id,user_id)
    values ('00000000-0000-4000-8000-000000000221','00000000-0000-4000-8000-000000000211',auth.uid());
    raise exception 'Removed member claim accepted';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$ begin
 if exists(select 1 from public.item_claims where user_id='00000000-0000-4000-8000-000000000202') then raise exception 'Removed member claims retained'; end if;
end $$;
rollback;
