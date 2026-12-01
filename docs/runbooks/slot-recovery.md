# Runbook: recover an invalidated replication slot

Source: design-checkpoint §4.2 "Recovery when the slot is invalidated"; E07 spec E7-R-2, E7-R-3; Phase 4 CONTEXT D-31; RESEARCH Pattern 9 and OQ-6.

Each service's connector reads its outbox through one replication slot, `cdc_<db>` (`<db>` is the service name with `-` replaced by `_`). If Postgres removes WAL the slot still needs, the slot is invalidated and the connector can no longer continue. This runbook restores it.

## When to run it

Run it when the slot-lag alert fires and the slot shows as lost:

```sql
select slot_name, wal_status, invalidation_reason from pg_replication_slots;
```

A slot to recover has `wal_status = lost` and `invalidation_reason = wal_removed`. Do not run it for a slot that is merely behind: the script refuses a slot whose `wal_status` is not `lost` unless you pass `--force`, because dropping a healthy slot forces a full re-snapshot of every retained row.

## The script

```
scripts/slot-recovery <service> [--dry-run] [--force]
```

`--dry-run` prints the four steps and runs nothing. The script performs, in order:

1. `PUT /connectors/cdc-<service>/stop`, then waits for the connector to report `STOPPED`.
2. `select pg_drop_replication_slot('cdc_<db>')`, when the slot still exists.
3. `DELETE /connectors/cdc-<service>/offsets`. Connect only accepts this on a stopped connector.
4. `PUT /connectors/cdc-<service>/resume`, then waits for the connector and its task to report `RUNNING`.

Every Connect call runs through `scripts/compose exec connect curl`, and the slot drop through `scripts/compose exec postgres psql`. No container on `services` or `ops` is given a path to Connect's REST API (K-6, §4.12).

Exit codes: 0 recovered; 2 usage, or the slot is still usable and `--force` was not given; 3 Connect refused the offsets reset; 4 a step failed or timed out.

## What consumers see

With its offsets gone, the connector takes a new snapshot of the outbox table and publishes every retained row again, in `seq` order. Consumers have already seen some of those events. The inbox absorbs the duplicates, so they have no second effect. No event is lost, because the outbox rows are still in the table until pruned.

## Fallback

If step 3 answers a non-2xx code, the script stops with exit 3 and does not resume. The connector stays stopped and the slot stays dropped. Delete the connector's key from the `connect-offsets` topic with the admin producer (a record with that key and a null value), then run `PUT /connectors/cdc-<service>/resume` by hand.

This fallback is unproven (RESEARCH OQ-6, Assumption A4). The chain test proves the normal reset in CI first; if it ever needs the fallback, record that in the phase notes.

## Settings that must hold

- `idle_replication_slot_timeout` must stay at its default (0, disabled). A non-zero value invalidates a quiet slot on its own (RESEARCH Pattern 9). The heartbeat keeps the slot moving, but this setting would defeat it.
- `max_slot_wal_keep_size` is `10GB` in production. The 64MB value in `platform/chain/overrides/slot-test.yaml` is a test condition only; `scripts/up` never applies it.
