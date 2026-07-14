# Production Schema v2 Preflight Report

Date: 2026-07-14 (Asia/Shanghai)

## Source Safety

- Source: `server/db-data/accounting.db`
- Source mode: status inspection plus migration of a temporary container copy only
- SHA-256 before and after: `8c798e6557a2e4ea175bd025b8ba78b08e5f08fd1052fabcede33c2d0f72a281`
- Size before and after: `45056` bytes
- Source mtime remained `2026-07-11 13:54:35.529132173 +0800`
- Production container image, status and start time remained unchanged

## Migration Dry Run

- Schema version: `0 -> 2`
- `users`: `2 -> 2`
- `activities`: `7 -> 7`
- `persons`: `25 -> 25`
- `expenses`: `41 -> 41`
- `configs`: `1 -> 1`
- `share_links`: `7 -> 7`
- `big_two_games`: `0 -> 0`
- `big_two_players`: `0 -> 0`
- `big_two_rounds`: `0 -> 0`
- `big_two_round_results`: `0 -> 0`
- `big_two_summary_shares`: `0 -> 0`
- `PRAGMA integrity_check`: `ok`
- `PRAGMA foreign_key_check`: no rows

## Application Verification

- Backend Node 20 test suite: 3 passed
- Frontend lint: passed
- Frontend production build: passed
- Existing Vite warning remains: main JavaScript chunk is over 500 kB
- Full `deploy-prod.sh check` from a clean temporary repository snapshot: passed
- Isolated release orchestration tests: check, frontend-only, backend without migration, full release, manual application rollback, migration failure rollback, backend startup failure rollback, frontend health failure rollback, incomplete-rollback maintenance gating and Nginx reload restoration all passed

## Production State

No migration, container restart, Nginx change or frontend switch was performed. Formal production deployment still requires an explicit `all` or `backend` invocation and the migration confirmation text.
