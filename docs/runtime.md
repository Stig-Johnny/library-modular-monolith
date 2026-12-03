# Event delivery and persistence

When a flow has the right messages but the wrong final state, check who writes the outbox row, when the handler commits, and which receipt suppresses a retry. The examples below follow the pilot through both modules. See the [duplicate-hold sequence](architecture/flows/duplicate-hold.md).

## Event delivery

- A change and the events it causes are written in **one transaction** in the owning module's
  database (outbox).
- Handlers receive events **at least once**. Each handler records a receipt keyed by
  `(eventId, handlerId)` in its own module's database, in the same transaction as its effects and any
  events it publishes. A repeat with an existing receipt is skipped.
- An outbox row is marked sent when **all** its handlers have committed.
- A failing handler is retried with backoff, up to 5 attempts, then the event is dead-lettered:
  today in the outbox row itself (its dead-letter column, J06); the plan adds `*_dead_letters`,
  where the operator's replay and skip commands work. Later events for the **same publishing
  aggregate** are held until it is replayed or skipped. Held streams and dead letters are metrics with alerts
  (ADR 0006).
- Crash tests stop the dispatcher between handlers, after a handler's commit and before marking
  sent, and before a handler's commit. Each asserts no lost and no double effect.
- Two dispatchers can see the same outbox row. SQLite reserves the writer before a dispatcher
  checks the receipt. A competing writer can return `SQLITE_BUSY` before a handler runs. A later
  pass skips committed receipts and delivers pending work.

## Commons: bus, outbox, dispatcher

`src/commons` is pure code: no built-ins (G2), no database, no clock or random numbers of its own.
Storage, time and ids come in through ports, so every rule above is testable in memory. The face
`src/commons/index.ts` exports:

| Name | Shape |
|---|---|
| `DomainEvent` | `{ eventId, type, schemaVersion, occurredAt, aggregateId, causationId, correlationId, payload }` (ADR 0006) |
| `Manifest` | the `module.ts` literal: `{ publishes: { [component]: readonly string[] }, handles: { … } }` |
| `OutboxRow` | `{ seq, event, publisher: { module, component }, attempts }`; `attempts` maps a `handlerId` to the failed attempts recorded for it so far |
| `OutboxStore` | per module: `append({ event, publisher })` (stores a copy; a second row with the same `eventId` throws), `due(now)` (pending rows in append order, skipping rows whose next attempt is later, the later rows of their aggregate, and aggregates that are held), `markSent(eventId)`, `failed(eventId, handlerId, error, attempt, nextAttemptAt)` (records the attempt count and when the row is due again), `deadLetter(eventId, handlerId, error, attempt)` (also holds the publishing aggregate). An unknown `eventId` throws |
| `ReceiptStore` | per module: `has(eventId, handlerId)`, `record(eventId, handlerId)`, which throws `DuplicateReceiptError` when the receipt exists (a SQLite adapter maps its primary-key error to it) |
| `Transaction` | per module: `<T>(work: () => T) => T`; a handler's effects, its receipt and the events it publishes commit together. **Not reentrant:** calling a module's transaction while it is running throws `NestedTransactionError`, in every adapter (SQLite has no nested `BEGIN`; a use case a handler calls takes the open transaction, it does not open one) |
| `ModulePorts` | `{ manifest, outbox, receipts, transaction }`, one per module |
| `createBus({ modules })` | `modules` maps each module name to its `ModulePorts`, the one map both the bus and the dispatcher read. `subscribe({ handlerId, module, component, type }, handler)` where `handler(event)`; `seal()`; `isSealed()`; `publisherFor(module, component)`; `handlersFor(type)` (frozen, in `handlerId` order), `moduleNames()` (sorted) and `ports(module)`, which throw until `seal()` has passed |
| `createDispatcher({ bus, clock, maxAttempts })` | throws unless the bus is sealed. `dispatchOnce(): number`, the number of handler runs it started |

Rules the tests pin down:

- **Wiring is checked at start-up** (G3's runtime half). `seal()` throws `WiringError` listing every
  difference between the registered handlers and the manifests' `handles`, in both directions; any
  `handlerId` used twice; the same `(module, component, type)` registered twice
  (`duplicate registration: <Event> -> <component> (<module>)`); a handler for a module not in
  `modules`; and a module whose ports are incomplete (`missing port: <port> (<module>)`).
  `subscribe` after `seal()` throws. Nothing dispatches before `seal()` has passed: an unsealed bus
  would see no handlers and mark every row sent, losing it.
- **Publisher identity.** `publisherFor(module, component)` returns `publish(event)`, which throws
  `PublisherError` unless the module's manifest lists `event.type` under that component's
  `publishes`; otherwise it appends to that module's outbox, inside the caller's transaction.
  Module and component names are looked up as own keys only (`Object.hasOwn`), so `constructor`
  is an unknown name, not a crash.
- **Dispatch.** `dispatchOnce()` visits the modules in name order and, for each, takes the rows due
  when the pass starts (all modules are read before any handler runs, so an event a handler
  publishes, into any module, waits for the next pass), in that module's append order. For each
  row it runs the subscribed handlers in `handlerId` order, each in its own module's transaction.
  Inside that transaction it checks the receipt: with one, the handler is skipped; otherwise it
  runs and its receipt is recorded. A `DuplicateReceiptError` for this same `(eventId, handlerId)` means another
  dispatcher got there first: the effects roll back and it counts as delivered, not as a failure.
  One a handler raises for anything else is an ordinary failure. When every handler
  has a receipt, the row is marked sent.
- **Retries belong to the dispatcher.** A throwing handler's transaction is rolled back by the port.
  The dispatcher computes the attempt number from the row's `attempts` and the next attempt time
  from the injected clock: after the n-th failure, `now + 2^(n-1) × 100 ms` (100, 200, 400, 800).
  At attempt `maxAttempts` (5) it calls `deadLetter` instead of `failed`. Only those two counts
  are per `(event, handler)`; a retry reruns only handlers with no receipt.
- **Ordering is per publishing aggregate.** A row that did not complete holds its aggregate
  (publishing module plus `aggregateId`) for the rest of the pass, so no event overtakes an
  earlier one from the same aggregate; other aggregates and modules carry on. A dead letter holds
  the aggregate until an operator replays or skips it (P3).
- A row with no handlers is marked sent at once.
- **Adapters are tested against the port, not trusted.** In-memory adapters live in
  `test/support/`, not in `src/`. The rules a store must keep (append order, what `due` skips,
  attempts, dead letters, duplicate receipts, no nesting) are one contract suite in
  `test/support/port-contracts.ts`, run against the memory adapters now and against SQLite in J06.

**Known limits (J05).**

- The gates check source references that spell out the factory name. A computed Node member name or a publisher passed on after creation needs wiring review.
- A row's next attempt is the latest one scheduled for any of its handlers that is not
  dead-lettered, so backoff is per row; a handler that starts failing late may wait for another
  handler's longer delay.
- After a dead letter the handlers after it in `handlerId` order do not run for that row, and the
  aggregate stays held: replay and skip are operator commands (P3).
- An error from the stores' own bookkeeping (`failed`, `deadLetter`, `markSent`) ends the pass, as
  a crash would; the next pass repeats from the receipts. If `deadLetter` throws, that handler
  runs once more.
- Two components that publish the same `aggregateId` string in one module share a hold, which
  holds more than needed, never less.

## SQLite and the pilot slice (J06)

J06 puts the commons ports on SQLite and builds the pilot slice. Rulings (owner, 2026-11-27):

- **One copy of the delivery logic.** Each module's `database.ts` opens its database, creates its
  tables and prepares its statements as string literals naming its own tables (G4 reads them as
  owned by the module). It hands the prepared statements, as a small `Statement` port
  (`run`, `get`, `all`), to commons adapters that implement `OutboxStore`, `ReceiptStore` and
  `Transaction`. Commons holds no SQL text and imports no built-in. The SQLite adapters pass
  `test/support/port-contracts.ts` unchanged.
- **Outbox rows carry their delivery state.** `<module>_outbox` has the event, its publisher, a
  sent flag, the attempts per handler, the next attempt time and the dead letters per handler
  (JSON text columns). `due(now)` reads the unsent rows in `seq` order and applies the ordering
  rules (held aggregates, rows not yet due and the later rows of their aggregate) in commons
  code, so the rules are written once for every adapter. `lending_dead_letters` stays for the
  operator's replay and skip commands (P3).
- **Receipts.** `lending_receipts` serves every lending handler, keyed by `(eventId, handlerId)`
  as its primary key; the adapter maps the key violation to `DuplicateReceiptError`. `catalogue`
  handles no events, so its `ReceiptStore` is commons' refusing store: any call throws
  (`seal()` already guarantees no catalogue handler exists).
- **Transactions.** `BEGIN IMMEDIATE`, `COMMIT`, `ROLLBACK` come from the factory; the commons
  adapter refuses nesting with `NestedTransactionError`. Use cases never open a transaction: the
  dispatcher opens one per handler, and a module's facade opens one per command.
- **Runtime SQL capability.** Each owner (component, or the module for its own tables) gets
  `{ sql }`, a tagged template built by a commons function from the owner's table list. It checks
  every statement at run time with the same rules as G4 (owner's tables only, no `ATTACH`,
  `PRAGMA` or quoted identifiers, one statement, values only in `${}`), then runs it through the
  factory's statement port.
- **Manifests are complete.** G3 compares each module's `module.ts` with that module's whole part
  of the `events` contract, and `seal()` requires a handler for every `handles` entry. So J06
  lists every event, and `book` and `dailysheet` get real handlers for every event they handle
  (small state changes). The publishers of events outside the slice (checkout, return, expiry,
  overdue) come in P4 and P5; until then nothing publishes them.
- **Not in J06:** the `patronprofile` HTTP endpoint and the G5 recorder (J07; J06's flow tests
  drive `patron`'s application API and assert final state only), the two-dispatcher test (J07), and replay or skip of dead letters (P3).

| Job | Builds | Done when |
|---|---|---|
| J06-A | Commons SQLite adapters over the `Statement` port, the refusing receipt store, the runtime SQL capability | The port contract suite passes on SQLite unchanged; the capability refuses `ATTACH` and another owner's table |
| J06-B | `catalogue`: database factory, `AddBookInstance`, `module.ts` | Adding a copy persists it and appends one outbox row in one transaction |
| J06-C | `lending`: database factory, `patron` (`PlaceOnHold`, policies, `CancelDuplicateHold`), `book` (state, `BookDuplicateHoldFound`), `module.ts` | Policy and duplicate tests pass through the ports |
| J06-D | `dailysheet`, `main.ts` wiring, flow tests for the three pilot flows (final state) | Each flow's final state holds; the stale-view duplicate ends with A holding the book |

## Concurrency: two different tests

1. **Running today: duplicate hold.** Two patrons place a hold while the dispatcher is paused. Once it drains, the first patron keeps the hold and the second patron’s hold is canceled. A single dispatcher makes the message order reproducible. [Duplicate-hold diagram](architecture/flows/duplicate-hold.md)
2. **Two SQLite dispatchers (J07-6).** Dispatcher A holds the lending writer while handling the second patron’s hold. Dispatcher B tries to drain the same file through a separate connection. SQLite returns error 5 (`SQLITE_BUSY`) before B records a delivery. The same lock prevents B from recording a failed attempt, so the error reaches the caller. A finishes its pass, leaving `BookDuplicateHoldFound` pending. The caller retries B, which cancels the second patron’s hold and leaves the first patron’s hold active. [Node test](../apps/node/test/flows/duplicate-hold.test.ts) · [C# test](../apps/dotnet/tests/Library.Tests/Flows/DuplicateHoldTests.cs)

The book repository also rejects a save that supplies an old version. The dispatcher reserves SQLite’s writer before reading that version, so the two-connection test exercises writer contention. [Node stale-save test](../apps/node/test/lending/book.test.ts) · [C# stale-save test](../apps/dotnet/tests/Library.Tests/Scenarios/LendingBookTests.cs)

## Test layers

| Layer | Scope | Database |
|---|---|---|
| Domain | One aggregate or policy; no I/O | none |
| Application | One use case through its ports, in-memory adapters | none |
| Module | A module through its `index.ts` | SQLite, temporary file |
| Flow (G5) | Several components; real bus, outbox and dispatcher | SQLite |
| HTTP | Patron profile routes over `node:http` | SQLite |
| Gates | G1–G6 against `src/` and their fixtures | — |

Every ported test names its Java source in a comment.
