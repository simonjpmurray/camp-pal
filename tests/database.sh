#!/usr/bin/env bash
# The tests run exclusively inside a fresh, isolated container.
set -euo pipefail
cd "$(dirname "$0")/.."
db=$(docker run --rm --network none -d -e POSTGRES_HOST_AUTH_METHOD=trust postgres:17 -c wal_level=logical)
trap 'docker stop --timeout 1 "$db" >/dev/null' EXIT
for i in {1..60}; do
  if docker exec "$db" pg_isready -h 127.0.0.1 -U postgres >/dev/null; then break; fi
  sleep 1
done
sql() {
  docker exec -i -e PGOPTIONS="-c client_min_messages=warning" "$db" psql -X -v ON_ERROR_STOP=1 -q -U postgres -d "$database" "$@"
}
database=postgres
sql <<'SQL'
create role anon;
create role authenticated;
create role service_role bypassrls;
create database canonical;
create database upgrade;
SQL
if sql -f - 2>/dev/null <<'SQL'
do $$ begin raise exception 'intentional failure'; end $$;
select 1;
SQL
then
  echo 'psql ignored an assertion failure' >&2
  exit 1
fi
for database in canonical upgrade; do
  echo "Testing $database"
  sql < tests/postgres-bootstrap.sql
  if [[ $database == canonical ]]; then
    sql < supabase/schema.sql
  else
    # Last canonical schema before the review. Requires checkout with history.
    git show bd63bb9b12668c2da585d2ad22ce15ecfa3b488d:supabase/schema.sql | sql
    sql < tests/upgrade-data.sql
    for migration in supabase/migrations/20261231*.sql; do
      sql < "$migration"
    done
    sql < tests/upgrade-check.sql
  fi
  sql < tests/organiser-accounts.sql
  sql < tests/review-authorization.sql
  sql < tests/review-push.sql
  cat tests/packing-db-setup.sql tests/packing-db-check.sql | sql
  sql < tests/concurrent-setup.sql
  join_trip() {
    sql <<SQL
begin;
set local role authenticated;
set local request.jwt.claims='{"sub":"00000000-0000-4000-8000-00000000030$1","is_anonymous":true}';
select public.join_trip_by_invite('concurrent');
select pg_sleep(0.25);
commit;
SQL
  }
  join_trip 2 &
  first=$!
  join_trip 3
  wait "$first"
  sql < tests/concurrent-check.sql
done
