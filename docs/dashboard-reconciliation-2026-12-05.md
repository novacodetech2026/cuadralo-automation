# Dashboard production reconciliation — 2026-12-05

## Confirmed cause

Audited main at `cd16fc8ca7514207e3676a86b80b467367de809a` against project `xtumewhjfajrwgadzysi`.

Production was missing the account/RBAC migration and the AI chain 20261209–20261212. Consequently 20261214 could not create the role-aware product RPCs because SKU/description were absent. These columns belong to 20261209, alongside conversation memory, search, restore and import RPCs; adding individual columns would not have reconciled the dependencies. Notification migration 20261213 was present under production version 20261205192005, with the original three-argument read RPC; preferences and category filtering from 20261215 were absent.

The initial dashboard's Promise.all rejected on the missing product RPC. Repository translation followed by context retranslation replaced the useful schema error with the generic message. Independently, sales/expenses were caught as empty arrays, producing false zeros; the sales repository also silently fell back to direct table reads on every RPC error.

## Compatibility changes

`20261205192523_reconcile_production_schema.sql` restores the documented public helper names using the existing private membership authorization rules. It preserves historical `ai_summary` notifications as `system` with `metadata.legacy_type`, and adapts the private emitter to that existing supported event type. No records are deleted. The missing columns are supplied by their original migration, not recreated ad hoc.

The compatibility prerequisite and these original migrations were applied in one atomic transaction, then PostgREST received `NOTIFY pgrst, 'reload schema'`:

- 20261204000000 — account_i18n_invitations_rbac
- 20261209000000 — ai_memory_search_restore_and_rbac
- 20261210000000 — ai_stabilization_security_and_idempotency
- 20261211000000 — ai_audio_attachment_mime_types
- 20261212000000 — ai_inventory_summary_rpc
- 20261214000000 — p0_employee_financial_isolation_and_rbac
- 20261215000000 — notifications_v2_categories_dedup_preferences

The new entries use repository versions. Existing historical production versions/names were preserved, including 20261213's production alias. The connector recorded atomic deployment 20261205193240 (`p0_reconcile_production_and_pending_dependencies`). `scripts/reconcile-production.py` reproduces the reviewed batch for the pre-repair baseline ONLY; it deliberately refuses duplicate ledger versions and must not be rerun on the repaired project.

Legacy repository filenames and production aliases predate this repair. A blind `supabase db push` is still inappropriate: it would replay already-applied legacy files. This repair reconciles the missing schema chain without rewriting that history.

## Frontend

Notifications/preferences now settle independently from the core dashboard queries. A failed financial query remains an error, exposes retry, and prevents rendering misleading totals. The direct-table sales fallback was removed. Error logging records only the operation, code and status, never payloads or SQL error details. Existing eight-language translations supply friendly errors.

## Verification

- Atomic preflight against the real production schema, rolled back, including temporary random tenant/user fixtures.
- After deployment: the same rollback-only SQL suite passed on production. Covers owner/admin/employee, tenant isolation, costs, product creation/editing, stock adjustment, manual sale, tax/discount calculation, idempotent retry, double-void rejection, restored stock, oversale prevention, notifications/read counts, owner PIN archive/restore.
- Required RPC signatures checked in pg_proc; anonymous execution denied, authenticated execution allowed with internal membership guards.
- Product count remained 4 and notification count remained 6. Public cost fields contain no values; `product_costs` is not published to Realtime.
- Supabase critical issue checks: security, performance and health all complete, no critical findings.
- TypeScript and production build passed.
- 145 Bun regression tests passed, including PostgreSQL/PGlite security and notification tests, actual CSV/XLSX parsing, audio-format fixtures, localization and simulated auth.
- 8 Playwright browser tests passed: checkout retry/localization, successful empty dashboard, independent notification failure, products/sales/expenses failure with no false zeros, employee financial-query exclusion. Browser backend responses are explicitly mocked.
- CI runs the full regression suite, Playwright and disposable Supabase/PostgreSQL concurrent sales. Its status must be checked on the final commit.

`cuadralo-ai` deployed as **v33**, JWT verification retained. All four deployed source files match the repository exactly: index.ts, nlu.ts, i18n.ts, memory.ts.

## Limits

No deployed frontend URL or authenticated Google AI Studio session was provided at audit time. The actual Google AI Studio deployment, real browser login, physical microphone and external AI-provider response require that environment and must not be reported as verified by mocked browser or SQL tests. No customer orders were used for testing. SQL test fixtures are rolled back.
