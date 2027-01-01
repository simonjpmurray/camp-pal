-- A browser endpoint belongs to exactly one account. If legacy records conflict,
-- retain the newest registration. Keep malformed legacy data inert.
alter table public.push_subscriptions add column if not exists endpoint text
  generated always as (case when octet_length(subscription->>'endpoint') <= 2048
    then subscription->>'endpoint' end) stored;
with ranked as (
  select id, row_number() over (partition by endpoint order by created_at desc nulls last, id) as rn
  from public.push_subscriptions where endpoint is not null
)
delete from public.push_subscriptions where id in (select id from ranked where rn > 1);
create unique index if not exists push_subscription_endpoint on public.push_subscriptions(endpoint);
drop policy if exists "Users manage own subscriptions" on public.push_subscriptions;
revoke all on public.push_subscriptions from public, anon, authenticated;
grant select,insert,update,delete on public.push_subscriptions to service_role;

-- The in-app notification is also the durable event-recipient outbox row.
alter table public.notifications
  add column if not exists event_id uuid,
  add column if not exists actor_id uuid,
  add column if not exists claimed_at timestamptz;
create unique index if not exists notification_event_recipient
  on public.notifications(type, event_id, user_id);
create index if not exists notification_pending on public.notifications(created_at)
  where event_id is not null and claimed_at is null;
revoke update on public.notifications from public, anon, authenticated;
grant update(read) on public.notifications to authenticated;

create table if not exists public.notification_limits (
  actor_id uuid references public.users on delete cascade,
  trip_id uuid references public.trips on delete cascade,
  bucket timestamptz not null,
  events integer not null,
  primary key (actor_id, trip_id)
);
alter table public.notification_limits enable row level security;
revoke all on public.notification_limits from public, anon, authenticated;

create or replace function public.enqueue_trip_notification()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  kind text;
  preview text;
  event_count integer;
begin
  if tg_table_name = 'trip_members' then
    if new.role = 'creator' then return new; end if;
    kind := 'join';
    select coalesce(nullif(trim(name), ''), 'Someone') || ' joined the trip.'
      into preview from public.users where id = new.user_id;
  else
    kind := 'message';
    preview := left(new.content, 140);
  end if;

  -- Serialize the per-user, per-trip minute budget, including concurrent events.
  insert into public.notification_limits as limits (actor_id, trip_id, bucket, events)
    values (new.user_id, new.trip_id, date_trunc('minute', clock_timestamp()), 1)
    on conflict (actor_id, trip_id) do update set
      events = case when limits.bucket = excluded.bucket then limits.events + 1 else 1 end,
      bucket = excluded.bucket
    returning events into event_count;
  if event_count > 20 then return new; end if;

  insert into public.notifications(user_id,trip_id,type,event_id,actor_id,message)
    select tm.user_id, new.trip_id, kind, new.id, new.user_id, preview
    from public.trip_members tm where tm.trip_id = new.trip_id and tm.user_id <> new.user_id
    on conflict (type,event_id,user_id) do nothing;
  return new;
end $$;
revoke all on function public.enqueue_trip_notification() from public, anon, authenticated;
drop trigger if exists notify_join on public.trip_members;
create trigger notify_join after insert on public.trip_members
  for each row execute function public.enqueue_trip_notification();
drop trigger if exists notify_message on public.messages;
create trigger notify_message after insert on public.messages
  for each row execute function public.enqueue_trip_notification();

-- Claim before external I/O. Web Push has no exactly-once protocol. Do not retry
-- ambiguous sends, which could deliver duplicates. In-app records survive failure.
create or replace function public.claim_push_deliveries(
  p_event_id uuid, p_kind text, p_actor_id uuid, p_trip_id uuid
) returns table(subscription_id uuid, recipient_id uuid, subscription jsonb, trip_id uuid, kind text)
language sql security definer set search_path = '' as $$
  with pending as (
    select n.id from public.notifications n
    where n.event_id is not null and n.claimed_at is null
      and n.created_at > now() - interval '1 day'
      and (p_event_id is null or (n.event_id = p_event_id and n.type = p_kind
        and n.actor_id = p_actor_id and n.trip_id = p_trip_id))
    order by n.created_at, n.id limit 100 for update skip locked
  ), claimed as (
    update public.notifications n set claimed_at = clock_timestamp()
    from pending where n.id = pending.id
    returning n.user_id, n.trip_id, n.type, n.actor_id
  )
  select s.id, c.user_id, s.subscription, c.trip_id, c.type
  from claimed c join public.push_subscriptions s on s.user_id = c.user_id
  where public.is_trip_member(c.trip_id, c.user_id) and public.is_trip_member(c.trip_id, c.actor_id)
$$;
revoke all on function public.claim_push_deliveries(uuid,text,uuid,uuid) from public, anon, authenticated;
grant execute on function public.claim_push_deliveries(uuid,text,uuid,uuid) to service_role;
