# User Social v1 Migration Report

Date: 2026-07-13 (Asia/Shanghai)

## Production Copy Dry Run

Source database was mounted read-only. Migration was applied only to a temporary container copy.

- Version: `0 -> 1`
- users: `2 -> 2`
- activities: `7 -> 7`
- persons: `25 -> 25`
- expenses: `41 -> 41`
- configs: `1 -> 1`
- share_links: `7 -> 7`
- `PRAGMA integrity_check`: `ok`
- `PRAGMA foreign_key_check`: no rows

## Fresh Database

- Final schema initialized at version `1`.
- Re-running status reported version `1` with no pending migrations.

## Development Database

- Automatic backup created before migration:
  `server/db-data-dev/accounting-dev.db.bak.20260712190040`
- Version: `0 -> 1`
- All protected table row counts remained unchanged.
- Development backend rebuilt and started successfully.
- Random session Cookie, `/auth/status`, `/me`, administrator statistics and user listing verified.

## Production Safety

No migration was applied to `server/db-data/accounting.db`. Formal production migration remains blocked by the deployment preflight until separately approved.
