---
title: Engineering approach
status: updated by hand, 2026-11-27 (states what is on main; the pilot slice is in progress in #24)
---

# Engineering approach

Seven principles shape this repo. For each: what it means here, what holds the code to it, and
where to check. A **gate** fails the build; **review** is a person or a fresh model reading the
diff. A principle that only review holds is weaker, and the table says which is which.

| Principle | What it means here | Held by | Check it |
|---|---|---|---|
| **Design first** | Module, layer, event, data and flow diagrams are approved before the code, and are the contract the code is checked against | Gates G1–G4 parse the diagrams in `docs/architecture/` | [Gates](verification/README.md#gates): each fails on its broken fixture |
| **Explicit ownership** | Each table, event and module has one owner. A table is reached only through its module's database; an event is published only by the module its diagram names | G4 (tables); G3 (publishers and handlers, checked again when the bus seals) | [data](architecture/data.md), [events](architecture/events.md) |
| **Modular by default** | One deployable. Each module has one public face (`index.ts`) and its own database; no import cycles | G1 (imports follow edges and go through faces), G2 (layers) | [ADR 0001](adr/0001-modular-monolith.md), [ADR 0003](adr/0003-database-per-module.md) |
| **Discover before creating** | Every worker job lists what it reuses before it writes; shared plumbing lives once, in `commons` | Review checks the reuse plan against the diff. The clone gate (G6) is designed, not built | [Job ledger](worker.md#job-ledger) |
| **Independent verification** | The model that writes the code cannot change the checks it runs, and a patch that touches the gates or the contracts needs the owner's approval. A different model reviews; only the owner merges | The worker VM's boundary, protected paths ([ADR 0005](adr/0005-ai-worker-under-review.md)), fresh reviews | [Worker boundary](worker.md#boundary), [review findings](reviews/README.md) |
| **Evidence over memory** | Decisions, findings and costs are written where the next reader, person or model, finds them | Review findings per job, the job ledger, the decisions log | [Decisions](decisions-log.md), [ledger](worker.md#job-ledger) |
| **Pragmatic complexity** | No broker, no event sourcing, no ORM, no runtime dependencies: an outbox on SQLite is enough for one deployable | [ADR 0002](adr/0002-zero-third-party-dependencies.md) and review | [Plan](00-plan.md#phases): PostgreSQL only in P7 |

## Intended, extracted, observed

Three views of the architecture, compared with each other rather than regenerated from the code:

- **Intended:** the approved diagrams.
- **Extracted:** `node tools/verify/extract.ts` writes the diagrams as the code has them, stamped
  with the commit, and their difference from the intended ones. Built.
- **Observed:** the G5 recorder will log the events each flow test actually delivers and compare
  them with the flow diagram. Designed (job J07).

Details: [Intended vs actual](verification/README.md#intended-vs-actual-d13). The same diagrams will
also be checked against a C# port and against the original Java (plan P9 and P10), so the contract
belongs to no single language.

## Durable delivery without extra infrastructure

- A change and the events it causes commit in **one transaction** (outbox).
- Delivery is **at least once**. Each handler records a receipt per `(eventId, handlerId)` in the
  same transaction as its effects, so a repeat changes nothing. Exactly-once delivery is not
  promised.
- A failing handler is retried with backoff, then dead-lettered, and later events of the same
  aggregate wait until it is replayed or skipped.

Details: [Event delivery](verification/README.md#event-delivery).

## Failure paths are part of the design

The flow diagrams include what happens when things go wrong. A duplicate hold is found after the
fact and compensated by its own command ([duplicate hold](architecture/flows/duplicate-hold.md),
decision D8). Failure events the original never publishes are a finding to fix, not to port
([F1](java-reference/README.md#findings)).

## Trade-offs

- The gates are a **detector, not a sandbox**: code in one process can still reach anything at
  runtime. Generated code runs only in the worker VM and in CI, and every patch is reviewed.
- A database per module gives up foreign keys across modules. Data crosses a boundary only as
  events, and each module keeps its own copy of what it needs.
- One deployable means one release: the modules ship together, by design.

## Not built here

| Topic | State |
|---|---|
| The pilot slice (catalogue, lending) and the runtime SQL check | In progress, [#24](https://github.com/Stig-Johnny/library-modular-monolith/issues/24) |
| G5 flows, G6 clones, G7 types | Designed in [Verification](verification/README.md#gates); G7 in [#9](https://github.com/Stig-Johnny/library-modular-monolith/issues/9) |
| A CI workflow | Not yet: the gates run in the worker VM before every merge |
| HTTP API, PostgreSQL | [Plan](00-plan.md#phases) phases P6 and P7 |
| Deployment and telemetry | Out of scope: this repo shows the code-level paved road, not operations |
| A search index over the code for agents | Out of scope: the diagrams, ADRs and review files are the knowledge, as plain files |
