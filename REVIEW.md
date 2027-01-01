# CampFire review checklist

Reviewed against main at bd63bb9b12668c2da585d2ad22ce15ecfa3b488d. All findings reproduced or confirmed by inspection. All 16 numbered findings and both follow-ups are fixed. The checks below identify the regression coverage for each change.

| Priority | Finding | Change | Validation |
| --- | --- | --- | --- |
| P1 | 1. Claim authorization | Current membership in RLS and composite item/trip and membership foreign keys | review-authorization.sql tests cross-trip insert/update, removal, outsiders and legitimate deletion |
| P1 | 2. Push destinations | Canonical HTTPS provider allowlist and key checks before registration and delivery. No redirect following | push.test.mjs mocks sender and rejects private hosts, credentials, wrong ports, malformed keys and redirects |
| P2 | 3. Registration | One owner per endpoint, multiple endpoints per user. Surface storage and HTTP failures | review-push.sql and push.test.mjs |
| P2 | 4. Logout | Serialize registration with device cleanup and revoke before sign-out. Use generic push text | Mocked browser subscription cleanup order and SQL reassignment with a second device |
| P2 | 5. Organiser controls | Pinned-only update grants, immutable message fields, insert guards for pin and priority | review-authorization.sql uses direct role writes |
| P2 | 6. Membership | Lock trip, count in transaction, cascade departing claims, preserve manual overrides and rescale | concurrent-check.sql, packing-db-check.sql and upgrade-check.sql |
| P2 | 7. Weather | Intersect campsite-local 16-day forecast with trip, trim cache after midnight, recompute advice and label partial forecasts | weather.test.mjs uses mocked Open-Meteo and two time zones |
| P2 | 8. Realtime | Publish packing items and notifications | concurrent-check.sql decodes pgoutput from two concurrent sessions |
| P2 | 9. Concurrent claims | Apply individual confirmed changes against current state | Chromium interleaves peer event with delayed claim |
| P2 | 10. Map | Publish coordinates synchronously and invalidate older label lookups | Chromium rapid selections and delayed results |
| P2 | 11. Failed operations | Check writes and affected rows, retain drafts, validate names, retry failed history | Browser fixtures simulate failures and retry |
| P2 | 12. Replay | Transactional event-recipient outbox, unique index, per-actor/trip budget and atomic claim | review-push.sql covers repeated drains, device transfer, limits and removal |
| P2 | 13. CI | Node 24 application and database jobs. Bundle fonts locally | npm test, lint, typecheck, build and test:db |
| P2 | 14. Accessibility | Contextual names, associated labels and keyboard controls | Chromium role and label queries |
| P3 | 15. SQL failures | Stop on first SQL error in scripts and runner | database.sh expects an intentional failing assertion to exit nonzero |
| P3 | 16. Scaling | Share template base quantities with suggestions and reconciliation | packing-scaling.test.mjs covers all three multipliers and bases above one |
| Follow-up | Custom item | Guard pending inserts, retain input and show errors | Chromium double activation with failed insert |
| Follow-up | Pin focus | Show pin button on focus | Chromium keyboard check |

## Installation and migration

For a new Supabase database use supabase/schema.sql. For an existing installation at the reviewed schema, back up first and apply the following files in order in a maintenance window, then release the matching application. Use a transaction per migration and stop on error. Earlier migration files assume pre-existing tables.

1. supabase/migrations/20261231000100_review_authorization.sql
2. supabase/migrations/20261231000200_review_push.sql

The first migration locks trips during recalculation. It archives claims without a matching membership or matching item/trip in public.invalid_claims_archive, accessible only to privileged operators. It preserves untracked quantities and quantities differing from the last generated value. Historical explicit edits equal to the old suggestion cannot be distinguished from untouched data. New explicit edits are recorded separately. The second migration retains the newest owner of duplicate endpoints and restricts subscription writes to service credentials.

Configure the existing Supabase keys, NEXT_PUBLIC_VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_EMAIL (a VAPID subject URI). The server creates in-app notifications on commit and clients request immediate delivery. An optional worker can POST /api/push/send with a bearer INTERNAL_WEBHOOK_SECRET of at least 32 characters to drain pending rows after client disconnects. Each drain claims up to 100 recipients from the last day. Push attempts are at most once to prevent duplicate alerts after uncertain network results. Failed sends can leave an in-app notification without a push. The budget permits 20 events per actor per trip per calendar minute. Excess events still save the message or membership.

## Local verification

Use Node 24 and the local placeholder Supabase URL and anon key in .github/workflows/application.yml for build verification. Run npm ci, npm test, npm run lint, npm run typecheck and npm run build. Run npm run test:db with Docker and the reviewed Git commit available. It starts an isolated PostgreSQL 17 instance and supplies the Supabase auth role and JWT function contracts. The SQL tests use real policies and logical decoding. They do not start hosted Auth or the Realtime websocket gateway. See tests/browser/workflows.mjs for Chromium setup and run both workflows.mjs and notifications.mjs from the repository root using Node. Browser tests use mocked services. No live push provider is needed.
