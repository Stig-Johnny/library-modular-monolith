---
title: Verification
status: reviewed 2026-11-26 — G1, G2 and the static parts of G3 and G4 built; the rest designed
---

# Verification

`node tools/verify/all.ts` runs the gates; G7 is the type check and test run. Both run in the
worker VM and, once G7 lands, in CI. **Built so far:** the contract parser, G1 and G2 (each broken
fixture fails with its expected message; `node --test` checks that), and the static parts of G3
and G4. Their start-up halves, G5, G6 and G7 are designed below and not built. A gate counts as working only once its broken fixture fails for the right reason.

## Gates

| Gate | Contract | Fails when |
|---|---|---|
| **G1 Modules** | [modules.md](../architecture/modules.md) | An import is not an edge; an import reaches past an `index.ts`; a cycle. Imports and re-exports are resolved, not pattern-matched |
| **G2 Layers** | [layers.md](../architecture/layers.md) | An import between layers is not an edge; a layer uses a built-in it is not allowed |
| **G3 Events** | [events.md](../architecture/events.md) | A manifest, a registered handler or a `publish` call's publisher identity differs from the diagram, in either direction |
| **G4 Data** | [data.md](../architecture/data.md) | `node:sqlite`, `.exec(` or `.prepare(` outside a module's factory; SQL naming another owner's table; `ATTACH`; SQL the gate cannot analyse |
| **G5 Flows** | [flows/](../architecture/flows/) | A recorded flow differs from its diagram (rules below); a flow has no test; a final-state assertion fails |
| **G6 Clones** | — | A clone of 60 or more normalised tokens (identifiers and literals replaced) in `src/` or `tools/`, unless listed in `tools/verify/duplicates-baseline.json` |
| **G7 Types and tests** | — | `tsc --noEmit --strict` fails (once `typescript` is approved); a test fails; a domain file under 90 % line coverage, counting files no test loads as 0 %; a policy mutant survives |

Each gate has a broken project under `tools/verify/fixtures/<gate>/`: an illegal import, a cycle, a
layer violation, an undeclared handler, a cross-owner query, an `ATTACH`, a flow out of order, a
copied function, a mutant policy. `node --test tools/verify` asserts each gate **rejects** its
fixture with the expected message and **accepts** `src/`. Fixtures are excluded from every
production scan and from type checking.

Why our own gates rather than dependency-cruiser and jscpd: our security rule for this project
(ADR 0002). In a team we would review and adopt those tools.

## Contract grammar v1

- A contract is a fenced `mermaid` block whose **second line** is `%% contract: <name>`. A file may
  hold several contracts; names are unique, except `flow`, which must be followed by
  `%% test: <path>`.
- Examples in prose use `%% example` and are ignored.
- Flowcharts: `a --> b`, event nodes `Name{{Name}}`, database nodes `id[(label)]`, blank lines.
  Sequence diagrams: `actor X`, `participant x`, `a->>b: Message` (command or port query),
  `a-->>b: Message` (event delivery).
- Anything else, a missing contract, or a duplicate name fails the parser.

## Source layout (what G1 and G2 read)

A file's place in `src/` decides its module, component and layer. The gates read nothing else.

| Path | Module | Component | Layer |
|---|---|---|---|
| `src/main.ts` | `main` | — | — |
| `src/commons/**` | `commons` | — | — |
| `src/catalogue/index.ts` | `catalogue` | `catalogue` | — (public face) |
| `src/catalogue/<layer>/**` | `catalogue` | `catalogue` | `<layer>` |
| `src/catalogue/database.ts` | `catalogue` | — | — (database factory) |
| `src/catalogue/module.ts` | `catalogue` | — | — (event manifest) |
| `src/lending/index.ts` | `lending` | `root` | — |
| `src/lending/database.ts` | `lending` | — | — (database factory) |
| `src/lending/module.ts` | `lending` | — | — (event manifest) |
| `src/lending/<component>/index.ts` | `lending` | `<component>` | — (public face) |
| `src/lending/<component>/<layer>/**` | `lending` | `<component>` | `<layer>` |

`<component>` is `patron`, `book`, `dailysheet` or `patronprofile`; `<layer>` is `domain`,
`application`, `infrastructure` or `web`. `src/commons/index.ts` is the face of `commons`. Any other
file under `src/` (including a non-`.ts` file, a symlink or a directory named `*.ts`) fails G1
("file outside the source layout").

**What the scanner reads.** Files under `src/` are printable ASCII with LF line ends; any other
character fails (a lone CR, U+2028 or U+2029 ends a `//` comment for JavaScript but not for a simple
scanner). It tokenizes every file, including the code inside `${ … }` of a template literal;
comments and the text of strings and templates are skipped. A backslash in code, and a `/` read as
division but followed by a quote or backtick, fail ("cannot analyse"). Every `from '<spec>'` must
belong to a recognised import or export; anything else fails rather than dropping the edge. It accepts
`import … from '<spec>'`, `import '<spec>'`, `import type … from '<spec>'`,
`export … from '<spec>'` (re-exports count as imports) and `import('<literal>')`. A relative
`<spec>` uses only `A-Z a-z 0-9 . _ / -` and must name an existing `.ts` file exactly as it is
spelled on disk, through no symlink (Node resolves a specifier as a URL, the gate as a path; `%`,
`\`, `?`, `#`, tabs and newlines would let the two disagree). Type-only imports count for G1 and G2 but not for cycles. Everything else fails G1:
`require(`, `import(` with a non-literal argument, a bare package name (no dependencies,
ADR 0002), a path that leaves `src/`, a missing file.

**No loading behind the scanner's back.** G1 fails on the identifiers `process`, `globalThis`,
`global`, `eval`, `Function` (also after `...`), `getBuiltinModule`, `createRequire` and `dlopen`,
on `.constructor`, a `constructor:` key or a `'constructor'` string, and on regular-expression
literals (use `new RegExp(…)`); the loading names count as bracket strings too
(`x['createRequire']`). `main.ts`, the composition root, may read `process.env` and
`process.argv`, and nothing else on this list (not `process['…']`, not `process.binding`). Every check runs Node with
`--disallow-code-generation-from-strings` (the `test` and `verify` scripts and the worker VM; CI
when G7 adds it), so
`eval` and `new Function` from strings throw however they are reached; `tools/verify/runtime.test.ts`
fails if a check runs without it.

The gates are a **detector, not a sandbox**. Generated code runs only in the worker VM and in CI,
and every patch is reviewed. The scanner is a tokenizer, not a JavaScript parser: it fails closed
where it cannot be sure, and the rules above close the routes a model could take by accident and
the deliberate ones that three independent reviews found, as far as a tokenizer can. Known limit:
a regex literal that the scanner reads as division can still hide the rest of its line when it is
deliberately shaped to (`if (ok) /a"/…`). A determined obfuscation like that is for review to
catch, not the gate.

**G1.** An import between two modules must be an edge of `modules` and must target the other
module's `index.ts` (`commons/index.ts` for `commons`). Inside `lending`, an import between
components must be an edge of `lending-components` and must target the component's `index.ts`;
an import from any lending component, `root` included, to another module must also be an edge of
`lending-components`. A module's `database.ts` may be imported as a value only by that module's
face (`catalogue/index.ts`, `lending/index.ts`), which wires it, and as `import type` by that
module's `infrastructure`; G1 fails on `export … from './database.ts'` (handing out an imported
binding by a local `export { … }` is G4's to catch). A cycle of value imports between files fails, naming the files.

**G2.** Inside one component, an import from one layer to another must be an edge of `layers`;
the public face and the database factory are not layers. Built-ins per layer are the table in
[layers](../architecture/layers.md); `infrastructure` may import `node:sqlite` only as
`import type`, because only the database factory opens a database (G4). Outside the layers,
`database.ts` may import `node:sqlite` and every other file (`main.ts`, `commons`, the public
faces) no built-in at all. `database.ts` may not re-export from `node:sqlite`
(`export … from 'node:sqlite'`); handing out a value it imported is G4's to catch. A layer
may not import its own component's `index.ts`: the face is for other components, and going
through it would hide a layer violation.

## Intended vs actual (D13)

`node tools/verify/extract.ts` draws the modules, lending-components and events diagrams as the
code has them (from the gates' own import graph and the manifests), stamped with the commit
(`GIT_COMMIT`), and lists for each what is built, what is designed but not built yet, and what is
built but not designed (which the gates reject). Every `all.ts` run ends with one line per diagram,
for example `design vs code: modules 0/6 edges built`, so progress against the design is visible in
every check. Generated blocks carry `%% generated: actual` and are never read as contracts.

## Code shapes G3 and G4 read

**Event manifest (G3).** Each module has a `module.ts` that holds one literal and nothing else
(no imports, no other statements):

```ts
export const manifest = {
  publishes: { patron: ['BookPlacedOnHold', 'BookHoldCanceled'], book: ['BookDuplicateHoldFound'] },
  handles: { book: ['BookPlacedOnHold', 'BookHoldCanceled'], patron: ['BookDuplicateHoldFound'] },
} as const
```

Keys of `publishes` and `handles` are components of that module (`catalogue` for catalogue); values
are arrays of event names as string literals. G3 reads it with the scanner's tokens and does not
run it; any other shape fails, as do a template literal anywhere in the file and a component listed
twice in one section (JavaScript would keep only the last). Once a module's `index.ts` exists, its
`module.ts` must exist too. Neither `module.ts` nor `database.ts` may be re-exported. G3 fails when the manifests and the `events` contract differ in
either direction: a publish or handle edge in one and not the other, a component that is not in the
module, or an event listed twice. `module.ts` is imported only by its module's face and by
`main.ts`; G2 allows it no built-in. At start-up the bus compares the handlers actually registered,
and the publisher each `publish` names, with the same manifests (J05).

**SQL (G4).** An owner runs SQL only through the capability its module's factory hands it, as a
tagged template whose tag is a member named `sql`: `` db.sql`SELECT version FROM books WHERE id = ${id}` ``.
`${ … }` stands for a bound value, never a name. The tag is written exactly so: no type arguments
(`db.sql<Row>`), no alias (`const q = db.sql`), no brackets (`db['sql']`); any `.sql` not followed
directly by a backtick, and any `'sql'` string, fails. G4 reads every such template in `src/` (the
scanner keeps the raw text of templates tagged `.sql`) and:

- finds the tables after `FROM` (a comma list too), `JOIN`, `INTO`, `UPDATE`, `TABLE` and the `ON`
  of `CREATE INDEX`; each must be a table the file's owner has in `data`, or a name its own `WITH`
  defines. A `WITH` name may not equal a table in `data`. As a backstop for positions the extractor
  does not read, every word or `'…'` string in the SQL that equals a table in `data`, or starts with
  `sqlite_`, must also be the owner's. The owner is the file's component, or its module for the factory; `main.ts`, `commons`,
  `lending/index.ts` and `module.ts` own no table and may hold no `sql` template;
- fails on `ATTACH`, `DETACH`, `PRAGMA`, `load_extension`, a backslash (template text is raw; an
  escape would change the SQL at runtime), a `${ … }` where a table name goes, a quoted identifier,
  an SQL comment, a statement that does not start with `SELECT`, `INSERT`, `UPDATE`, `DELETE`,
  `WITH`, `CREATE TABLE` or `CREATE [UNIQUE] INDEX`, and more than one statement in a template
  ("SQL G4 cannot analyse");
- fails on `.exec` and `.prepare` (also `.exec?.(` and `['exec']`) anywhere except the module's
  `database.ts` (a value import of `node:sqlite` outside it is already G2's). Inside the factory,
  their argument must be a string literal, and G4 analyses it like a template, owned by the module.

The static rules are a detector. Aliases the scanner cannot follow (`const { sql: q } = db`) are
caught at runtime: each capability belongs to one owner and checks every statement itself (J05).

The factory's own SQL (creating tables, the outbox, receipts and dead letters) is in `database.ts`
and is owned by the module. The same rules run again at runtime inside the capability (J05).

## G5: how a flow is compared

The recorder wraps the command entry points of every use case, every port adapter, the HTTP router
and the bus. It records, for each message, the sender, the receiver, the name and the publication
it belongs to. A scenario ends when the outbox is drained.

```ts
const expected = await readFlow('place-on-hold');      // parsed from the diagram
const recorded = await runScenario(app, placeOnHold);  // until the outbox is empty
assertFlow(recorded, expected);                        // rules below
assertFinalState(app, { book: 'onHold', heldBy: 'A' });
```

- **Dispatch is deterministic by design:** one dispatcher per module outbox, FIFO, and all handlers
  of an event finish before any event they caused is dispatched. So the order across deliveries is
  part of the contract.
- **Order within one delivery group is not.** Consecutive `-->>` lines with the same sender and
  event name are one publication delivered to several handlers; they are compared as a set. **A
  receiver that repeats starts the next publication** (D12): in `duplicate-hold`, the four
  `BookPlacedOnHold` lines are patron A's publication (to `book` and `dailysheet`, in any order),
  then patron B's, and A's must come first.
- Every flow also asserts **final state**: a correct sequence can still end in the wrong state.

## Event delivery

- A change and the events it causes are written in **one transaction** in the owning module's
  database (outbox).
- Handlers receive events **at least once**. Each handler records a receipt keyed by
  `(eventId, handlerId)` in its own module's database, in the same transaction as its effects and any
  events it publishes. A repeat with an existing receipt is skipped.
- An outbox row is marked sent when **all** its handlers have committed.
- A failing handler is retried with backoff, up to 5 attempts, then the event is moved to
  `*_dead_letters` and later events for the **same publishing aggregate** are held until it is
  replayed or skipped by an operator command. Held streams and dead letters are metrics with alerts
  (ADR 0006).
- Crash tests stop the dispatcher between handlers, after a handler's commit and before marking
  sent, and before a handler's commit. Each asserts no lost and no double effect.

## Commons: bus, outbox, dispatcher

`src/commons` is pure code: no built-ins (G2), no database, no clock or random numbers of its own.
Storage, time and ids come in through ports, so every rule above is testable in memory. The face
`src/commons/index.ts` exports:

| Name | Shape |
|---|---|
| `DomainEvent` | `{ eventId, type, schemaVersion, occurredAt, aggregateId, causationId, correlationId, payload }` (ADR 0006) |
| `Manifest` | the `module.ts` literal: `{ publishes: { [component]: readonly string[] }, handles: { … } }` |
| `OutboxStore` | per module: `append(row)`, `due(now)` (pending rows in append order, skipping rows whose next attempt is later, the later rows of their aggregate, and aggregates that are held), `markSent(eventId)`, `failed(eventId, handlerId, error, now)` (returns the attempt count and schedules the next attempt), `deadLetter(eventId, handlerId, error)` (also holds the publishing aggregate) |
| `ReceiptStore` | per module: `has(eventId, handlerId)`, `record(eventId, handlerId)` |
| `Transaction` | per module: `<T>(work: () => T) => T`; a handler's effects, its receipt and the events it publishes commit together |
| `createBus({ manifests, outboxes })` | `subscribe({ handlerId, module, component, type }, handler)` where `handler(event)`; `seal()`; `publisherFor(module, component)` |
| `createDispatcher({ bus, outboxes, receipts, transactions, clock, maxAttempts })` | `dispatchOnce(): number`, the number of handler runs it made |

Rules the tests pin down:

- **Wiring is checked at start-up** (G3's runtime half). `seal()` throws `WiringError` listing every
  difference between the registered handlers and the manifests' `handles`, in both directions, and
  any `handlerId` used twice. `subscribe` after `seal()` throws.
- **Publisher identity.** `publisherFor(module, component)` returns `publish(event)`, which throws
  `PublisherError` unless the module's manifest lists `event.type` under that component's
  `publishes`; otherwise it appends to that module's outbox, inside the caller's transaction.
- **Dispatch.** `dispatchOnce()` visits the modules in name order and, for each, takes the rows due
  when the pass starts, in that module's append order (one FIFO stream per module outbox; events a
  handler publishes wait for the next pass). For each row it runs the subscribed handlers in `handlerId` order, each in its own module's transaction: a handler
  with a receipt is skipped; otherwise it runs and its receipt is recorded in the same transaction.
  When every handler has a receipt, the row is marked sent. A throwing handler's transaction is
  rolled back by the port, the failure is recorded with backoff (`2^attempt × 100 ms` from the
  injected clock: 100, 200, 400, 800 ms), and when that handler reaches `maxAttempts` (5) the event
  is dead-lettered for it and its publishing aggregate held; later rows of that aggregate wait. A row
  that did not complete holds its aggregate for the rest of the pass, so no event overtakes an
  earlier one from the same aggregate. A row
  with no handlers is marked sent at once.
- In-memory adapters for these ports live in `test/support/`, not in `src/`.

## Concurrency: two different tests

1. **Stale view, deterministic.** Two patrons place a hold while the dispatcher is paused. Draining
   produces the duplicate and its compensation ([flow](../architecture/flows/duplicate-hold.md)).
   No race is involved, so it runs once.
2. **Version conflict, real.** Ordering is guaranteed per *publishing* aggregate, so A's and B's
   `BookPlacedOnHold` (from two patron aggregates) may be handled at the same time by two
   dispatchers. Both then write the same row: **`books`, guarded by its `version` column**. The test
   runs two dispatchers on two connections, with a barrier in the book repository after the read and
   before the write (5 s timeout). The second write must fail with `AggregateRootIsStale`, retry
   (at most 3 times), re-read, and end in the same final state as test 1.

Flow tests (G5) always run with one dispatcher per module, so their order is deterministic; test 2
asserts final state only.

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

## In CI

One job on `ubuntu-latest`, no secrets, using only the SHA-pinned `actions/checkout` and
`actions/setup-node` from the approved list:

```yaml
- run: npm ci --ignore-scripts   # only the pinned typescript, once approved
- run: NODE_DISABLE_COMPILE_CACHE=1 ./node_modules/.bin/tsc --noEmit --strict   # never npx (see security review)
- run: node --test --experimental-test-coverage
- run: node tools/verify/all.ts
```

## Who may change a contract

Here: the owner, and an independent AI review must agree. In a team: each module's contract file is
owned by that module's team (CODEOWNERS), and the platform team owns `tools/verify/`; an
architecture change needs both.
