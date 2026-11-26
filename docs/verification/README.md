---
title: Verification
status: reviewed 2026-11-26 — G1 and G2 built; G3–G7 designed
---

# Verification

`node tools/verify/all.ts` runs the gates; G7 is the type check and test run. Both run in the
worker VM and, once G7 lands, in CI. **Built so far:** the contract parser, G1 and G2 (each broken
fixture fails with its expected message; `node --test` checks that). G3–G7 are designed below and
not built. A gate counts as working only once its broken fixture fails for the right reason.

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
| `src/lending/index.ts` | `lending` | `root` | — |
| `src/lending/database.ts` | `lending` | — | — (database factory) |
| `src/lending/<component>/index.ts` | `lending` | `<component>` | — (public face) |
| `src/lending/<component>/<layer>/**` | `lending` | `<component>` | `<layer>` |

`<component>` is `patron`, `book`, `dailysheet` or `patronprofile`; `<layer>` is `domain`,
`application`, `infrastructure` or `web`. `src/commons/index.ts` is the face of `commons`. Any other
file under `src/` (including a non-`.ts` file, a symlink or a directory named `*.ts`) fails G1
("file outside the source layout").

**What the scanner reads.** It tokenizes every file, including the code inside `${ … }` of a
template literal; comments and the text of strings and templates are skipped. It accepts
`import … from '<spec>'`, `import '<spec>'`, `import type … from '<spec>'`,
`export … from '<spec>'` (re-exports count as imports) and `import('<literal>')`. A relative
`<spec>` must name an existing `.ts` file exactly as it is spelled on disk, with no `%`, `\`, `?` or `#`
(Node resolves a specifier as a URL, the gate as a path; each of these would let the two
disagree). Type-only imports count for G1 and G2 but not for cycles. Everything else fails G1:
`require(`, `import(` with a non-literal argument, a bare package name (no dependencies,
ADR 0002), a path that leaves `src/`, a missing file.

**No loading behind the scanner's back.** Outside `src/main.ts`, G1 fails on the identifiers
`process`, `globalThis`, `global`, `eval`, `Function`, `getBuiltinModule`, `createRequire` and
`dlopen`, on `.constructor` member access, and on regular-expression literals (use
`new RegExp(…)`; a `/` the scanner cannot classify could otherwise hide the rest of a line).
`main.ts` is the composition root and the only place that reads the environment.

The gates are a **detector, not a sandbox**: generated code also runs only in the worker VM and in
CI, and every patch is reviewed. The rules above close the routes a model could take by accident
and the obvious deliberate ones.

**G1.** An import between two modules must be an edge of `modules` and must target the other
module's `index.ts` (`commons/index.ts` for `commons`). Inside `lending`, an import between
components must be an edge of `lending-components` and must target the component's `index.ts`;
an import from any lending component, `root` included, to another module must also be an edge of
`lending-components`. A module's `database.ts` may be imported as a value only by that module's
face (`catalogue/index.ts`, `lending/index.ts`), which wires it, and as `import type` by that
module's `infrastructure`. A cycle of value imports between files fails, naming the files.

**G2.** Inside one component, an import from one layer to another must be an edge of `layers`;
the public face and the database factory are not layers. Built-ins per layer are the table in
[layers](../architecture/layers.md); `infrastructure` may import `node:sqlite` only as
`import type`, because only the database factory opens a database (G4). Outside the layers,
`database.ts` may import `node:sqlite` and every other file (`main.ts`, `commons`, the public
faces) no built-in at all. `database.ts` may not re-export anything from `node:sqlite`. A layer
may not import its own component's `index.ts`: the face is for other components, and going
through it would hide a layer violation.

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
