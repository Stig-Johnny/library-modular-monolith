---
title: Engineering approach
status: updated by hand, 2026-11-27 (as of the J06 branch; the pilot slice is still being built in #24)
---

# Engineering approach

Seven principles shape this repo. For each one, the table says what it means here, what holds the
code to it, and where to check. A **gate** is a check that fails the build. **Review** is a second
model or a person reading the diff. A principle that only review holds is weaker, and the table
says which is which. Words such as *outbox* and *receipt* are explained in
[Verification](verification/README.md#event-delivery).

| Principle | What it means here | Held by | Check it |
|---|---|---|---|
| **Design first** | Module, layer, event, data and flow diagrams are approved before the code. They are the contract the code is checked against | Gates G1–G4 parse the diagrams in `docs/architecture/` | [Gates](verification/README.md#gates): each fails on its broken fixture |
| **Explicit ownership** | Each table, event and module has one owner. Code may name only its own component's tables. A module publishes only the events its diagram lists | G4 for tables: a static check, and at runtime each owner's SQL capability refuses any other table. G3 for events: manifests must match the diagram, and the bus refuses an unlisted event when it is published. Which code may call which publisher is not checked yet | [data](architecture/data.md), [events](architecture/events.md) |
| **Modular by default** | One deployable. Each module has one public entry file (`index.ts`) and its own database. No cycles of value imports | G1 (imports follow the diagram and go through the entry file), G2 (layers), G4 and [ADR 0003](adr/0003-database-per-module.md) (own database) | [ADR 0001](adr/0001-modular-monolith.md) |
| **Discover before creating** | From J05 on, every worker job lists what it reuses before it writes. Shared plumbing goes in `commons` | Review checks the reuse plan against the diff. Nothing checks for copies until the clone gate (G6) is built | [Plan](00-plan.md#evidence-features-d13), [job ledger](worker.md#job-ledger) |
| **Independent verification** | The model that writes the code cannot change the checks it runs. A patch that touches the gates, the contracts or a ported test's expected values needs the owner's approval. A second model reviews every patch; only the owner merges | The worker VM's boundary and the protected paths in [ADR 0005](adr/0005-ai-worker-under-review.md) | [Worker boundary](worker.md#boundary), [review findings](reviews/README.md) |
| **Evidence over memory** | Decisions, findings and costs are written where the next reader, person or model, finds them | Review findings per job, the job ledger, the decisions log | [Decisions](decisions-log.md), [ledger](worker.md#job-ledger) |
| **Pragmatic complexity** | No runtime packages. Events go through an in-process bus and an outbox in each module's own database, with no broker | G1 fails a bare package import; [ADR 0002](adr/0002-zero-third-party-dependencies.md); review | [Plan](00-plan.md#phases): PostgreSQL only in P7 |

## Intended, extracted, observed

Three views of the architecture are compared with each other:

- **Intended:** the approved diagrams.
- **Extracted:** `node tools/verify/extract.ts` writes the diagrams as the code has them, stamped
  with the commit, and their difference from the intended ones. Built.
- **Observed:** the G5 recorder will log the events each flow test actually delivers and compare
  them with the flow diagram. Designed (job J07).

Details: [Intended vs actual](verification/README.md#intended-vs-actual-d13). The same diagrams will
also be checked against a C# port and against the original Java (plan P9 and P10), so the contract
belongs to no single language.

## Durable delivery without extra infrastructure

- A change and the events it causes commit in **one transaction**: the events go into an outbox
  table in the same database.
- Delivery is **at least once**; exactly once is not promised. Each handler records a receipt per
  `(eventId, handlerId)` in the same transaction as its effects, so a repeat changes nothing.
- A failing handler is retried with backoff, then moved to a dead-letter table. Later events from
  the same source record wait until an operator replays or skips it.

These rules are built and tested in `commons`, in memory and over SQLite. The replay and skip
commands are planned for P3. Details:
[Event delivery](verification/README.md#event-delivery).

## Failure paths are part of the design

The flow diagrams include what happens when things go wrong. A duplicate hold is found after the
fact and undone by its own command ([duplicate hold](architecture/flows/duplicate-hold.md),
decision D8). Failure events the original never publishes are a finding to fix, not to port
([F1](java-reference/README.md#findings)).

## Trade-offs

- The gates are a **detector, not a sandbox**. A deliberately obfuscated patch can still slip past
  the scanner, so review reads every patch. Generated code runs only in the worker VM.
- A database per module gives up foreign keys across modules. Data crosses a boundary only as
  events, and each module keeps its own copy of what it needs.
- One deployable means one release: the modules ship together, by design.

## Not built here

| Topic | State |
|---|---|
| The pilot slice: catalogue and the book component are built; patron, the daily sheet and the flow tests are next | In progress, [#24](https://github.com/Stig-Johnny/library-modular-monolith/issues/24) |
| G5 flows, G6 clones, G7's coverage and mutation checks | Designed in [Verification](verification/README.md#gates). G7's type check (`tsc --strict`) is built and runs in the worker VM; the rest of G7 is in [#9](https://github.com/Stig-Johnny/library-modular-monolith/issues/9) |
| A CI workflow | Not yet: the gates run in the worker VM |
| Metrics, health checks, feature flags | Designed in [ADR 0006](adr/0006-runtime-safety.md), planned for P3 and later |
| HTTP API, PostgreSQL | [Plan](00-plan.md#phases) phases P6 and P7 |
| Deployment | Out of scope: this repo shows the code, not how it is operated |
