# Recovery spike · results

Run three times on 20 Nov 2026 from the files in this folder. Throwaway. It tests what the capacity spike left unproven: what happens to change-data capture when the database goes away, when a replication slot passes its size cap, and whether admin ports can be kept from the platform network. `run-tests.sh` produced these; `test-output.txt` is the third run, with all 19 checks passing. Between the runs the supervisor was changed to start once Postgres and Kafka are up, without waiting for Kafka Connect, and to fail its own health check when it cannot reach Postgres or Kafka Connect; and the check that Kafka Connect is out of a service's reach was changed to test its port, not its name. For the third run every container's memory limit was made to cover swap, and Kafka and Kafka Connect were told to exit when they run out of memory.

**Where it ran:** Docker Desktop 4.75 on a 16 GB Windows arm64 laptop, inside an 8 GB WSL2 virtual machine. Five containers: Postgres 18, Kafka 4.2.2, Debezium 3.7.1 on Kafka Connect, a supervisor, and a probe standing in for a platform service.

**What it does not show.** A host reboot. A power cut. A connector failure that is not about its slot.

## Results

| # | Question | Result |
|---|---|---|
| 1 | Does a database outage fail the connector? | **No.** With Postgres stopped for ninety seconds, the task stayed running. It reconnected by itself when Postgres returned, and the next row was delivered |
| 2 | What happens when a slot passes `max_slot_wal_keep_size`? | **Postgres marks it lost and keeps it.** Both connectors were stopped for the test, and both slots were lost together: the change log and its cap are shared by the whole server |
| 3 | Does anything notice? | **No.** Kafka Connect reported the task as running. Compose reported the container as healthy. The connector kept retrying and published nothing |
| 4 | Does a supervisor put it right? | **Yes.** A 30-line script on the admin network, holding only the replication role, dropped both lost slots. The connectors took new slots and re-read their outboxes in commit order: the rows written while nothing listened arrived, and the neighbour re-sent what it had already sent, in order |
| 5 | Can Kafka's controller port be kept from the platform network? | **Yes.** Bound to loopback, it was closed from a platform container while the client port stayed open |
| 6 | Can Postgres keep its superuser and the replication role off the platform network? | **Yes,** with host-based rules by network address. Both were refused from the platform network; a service's own role was accepted |
| 7 | Do the products run with every Linux capability dropped? | **Yes.** Kafka, Kafka Connect, the supervisor and the probe needed none. Postgres needed five added back for its start-up script: `CHOWN`, `DAC_OVERRIDE`, `FOWNER`, `SETGID`, `SETUID` |

## Notes for the chassis

- **Do not use a connector task's state as the signal that publishing works.** Use the slot: `active` and `wal_status` in `pg_replication_slots`.
- **Every stopped connector's slot is lost together,** when the cause is change log volume. The cap in ADR 0010, R-10.7 is for the whole server. A slot whose connector was running was not tested.
- The re-read is ordered by a sequence column on the outbox, through `snapshot.select.statement.overrides`.
- A secret file mounted from a Windows host arrives readable by everyone, so a tool that insists on tight permissions, as `psql` does with a password file, will ignore it. The supervisor reads the password from the file itself.
- Host-based rules need the admin network to have a fixed address range.
- The supervisor here has no timeouts, no limit on restarts and no metrics. ADR 0010, R-10.12 asks for all three. Restarting a failed task was not exercised: nothing in the test failed a task. Its health check was not made to fail either.

## Reproduce

```bash
cd docs/adr/evidence/recovery-spike
docker compose up -d --wait
bash run-tests.sh
docker compose down -v
```
