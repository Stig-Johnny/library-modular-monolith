---
title: Notes for AI agents
status: updated by hand 2026-12-02 by the lead (Claude) at the handover to Codex (A-1, D51, D54); the generated repository map follows in A-2
---

# Notes for AI agents

This repository is two ports of [`ddd-by-examples/library`](https://github.com/ddd-by-examples/library),
Node/TypeScript and C#/.NET 10, held to **one set of diagrams** by gates that fail the build when the
code drifts from them. If you review or change the code, read this page first. Every link here works
from a raw GitHub URL, so you need no clone, terminal or API to follow it.

## Where the work stands

Updated by hand 2026-12-02 by the lead (Claude), at the handover to Codex (D55).

- **Built:** the pilot slice in both apps, gates G1 to G8 on both (G7 in part, as
  [Verification](docs/verification/README.md) says), the G5 flow recorder and compare in both
  (J07-1 to J07-5), and V-1 to V-6 (the gates read TypeScript through its own parser).
- **Next, in order** ([plan](docs/00-plan.md), decisions D52 and D54): V-7 (split `tools/verify`
  into an engine and a per-repo config; start with a design pass that counts what moves, then prove
  old and new give the same results, as V-6 did), V-10 to V-12, V-8 (a sizing note only), A-2,
  J07-6, the demo D-0 to D-4 with V-9, then M1, P7 and P3's runtime layer, then P10 (the Java
  extractor over the original only).
- **Open:** issues #9, #19, #27, #45, #99, and the low-severity findings in
  [review follow-ups](docs/reviews/follow-ups.md).

## Read in this order

1. [README](README.md): what it is, where each app lives, its entry points.
2. [Architecture](docs/architecture/README.md) and its five contracts: [modules](docs/architecture/modules.md)
   (which module and component may use which), [layers](docs/architecture/layers.md),
   [events](docs/architecture/events.md) (who publishes and who handles each event),
   [data](docs/architecture/data.md) (who owns which table) and [flows](docs/architecture/flows/)
   (sequence diagrams of the use cases).
3. [Code standards](docs/code-standards.md): what every change is held to.
4. [Verification](docs/verification/README.md): each gate, how it reads the code, how it can fail;
   the C# rules are in its section "The C# app".
5. [Java reference](docs/java-reference/README.md): the business rules as scenarios (S1–S26) and the
   defects found in the original (F1–F13); tests name the scenario they pin.
6. [Decisions log](docs/decisions-log.md): every design decision, who made it, the owner's words.

## Layout

| Path | What |
|---|---|
| `apps/node/src/{catalogue,lending,commons}` | Node modules. `catalogue` and `lending` are the bounded contexts; `lending` has the components `patron`, `book`, `dailysheet` and `patronprofile`; `commons` is the shared kernel (bus, outbox, dispatcher, SQL capability, ids). Each component's `index.ts` is its face: other code imports only that. |
| `apps/node/src/main.ts` | The composition root: `createLibrary` |
| `apps/node/test` | Node tests: `flows/` (end to end, one per flow diagram), `lending/`, `catalogue/`, `commons/` |
| `apps/dotnet/src/Library.{Commons,Catalogue,Lending}` | The C# modules, one project each; folders `Domain`, `Application`, `Infrastructure`, `Web` are the layers. `CatalogueModule.cs` and `LendingModule.cs` wire each module; `*Database.cs` is each module's only database factory. |
| `apps/dotnet/src/Library/Main.cs` | The C# composition root: `LibraryMain.CreateLibrary` |
| `apps/dotnet/tests/Library.Tests` | C# tests; every Node test has a C# test with the same name (test-name parity) |
| `tools/verify` | The gates, their tests and their deliberately broken fixtures |
| `docs/` | Contracts, decisions, reviews, security reviews of every third-party tool |

## Rules the gates enforce

- **G1 modules, G2 layers, G3 events, G4 data:** the code's imports, events and SQL must match the
  diagrams. An edge in the code that the diagram does not have fails, with its file and line.
- **G5 flows:** each flow test records what the app did (calls and event deliveries) and the log must
  match the flow's sequence diagram.
- **G6:** 60 or more repeated tokens fail (one home for each piece of logic).
- **G7:** `tsc --strict`, and the C# build with warnings as errors.
- **G8:** a cast needs a one-line reason; no unused export; no assertion inside an `if` in a test; a
  test reaches no file writer (only the app's composition root writes the flow log).
- **C#:** the same contracts through `tools/verify/dotnet-extract.ts`, plus: no `async`, reflection,
  `global using` or extension members; SQL only through the module's capability; no file access but the
  flow-log writer in `Library/Main.cs` (D50), and a C# test only reads files. The full list is in
  Verification, "The C# app".
- **Built-ins:** each layer may use only the built-ins `layers.md` allows (for example `node:http` only
  in a `web` layer; `node:fs` only in `main.ts`, D46).

## Conventions

- Names come from the domain and the diagrams; comments say why and cite the scenario or finding
  (`S18`, `F2`) or the decision (`D45`) a rule comes from.
- A validated value has its own type (`BookId`, `PatronId`); rejections are values, not exceptions.
- Every test names the rule it pins and would fail without it; a fix comes with a negative control.
- A change to a box or an arrow starts with the diagram, in the same pull request.
- `tools/`, the build files under `apps/dotnet` and the contracts are owned by the lead; a worker
  changes `apps/*/src` and is given its tests.

## Commands

```sh
npm ci --ignore-scripts      # typescript 6.0.3, the one dev dependency
npm run verify               # gates G1-G4, G6, G8, the C# extractor and test-name parity
npm run typecheck            # tsc --strict
npm test                     # Node tests
```

The C# build and test commands are CI's `dotnet` job in `.github/workflows/ci.yml` (the reviewed SDK
10.0.404, a locked restore from a local feed of exactly the pinned packages, then `dotnet exec` of the
test assembly with the exact count from `tools/verify/expected-tests.json`).

`npm run verify` prints one `design vs code: <diagram> N/M edges built` line per diagram for each app;
an edge that is designed but not built yet is counted, not failed.

## How a change lands

- One issue, one branch (`feature/`, `fix/`, `docs/`, ...), one pull request with `Closes #N` and a
  `## Work record` section: who wrote it, which models (with ids), which reviews and their verdicts,
  what ran. Never push to `main`; never force-push (merge `main` in instead).
- Scan the branch with gitleaks (8.30.1, as CI) before its first push.
- CI's required `check` and `dotnet` jobs must both pass on the exact head; a run with no checks is
  not green.
- A gate or rule change shows it can fail: a broken fixture, and a negative control (break the code,
  see the gate fail, restore). Security-relevant code gets a fresh, independent review until it
  approves; low-severity findings go to [review follow-ups](docs/reviews/follow-ups.md).
- The owner merges, or gives the word to merge that exact head. Each decision goes into the
  [decisions log](docs/decisions-log.md) with the owner's words; docs change in the same pull
  request or in the batch that closes the plan step.
- Third-party code (a package, an action, a tool) is reviewed in [`docs/security`](docs/security)
  and approved by the owner before it is used.

## Where things are reviewed

Each merged change has its review report and findings in [`docs/reviews`](docs/reviews) or in its pull
request body ("Work record"). Third-party code is reviewed before use: [`docs/security`](docs/security).
