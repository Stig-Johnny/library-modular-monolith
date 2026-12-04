# Library: a modular monolith in Node and C#

What happens when two patrons try to hold the same book? This project implements that scenario in Node/TypeScript and C#/.NET 10. Both apps use SQLite and follow the same sequence diagram. CI checks the messages they send, and the tests check who ends up holding the book. [See the duplicate-hold flow](docs/architecture/flows/duplicate-hold.md)

**Try it.** [Download the duplicate-hold replay](demo/duplicate-hold.html?raw=true) and open the HTML file in a browser. Choose Node or C# and follow a recorded run through the same diagram. The page works offline.

**Try the lending desk.** Choose Node or C#, catalogue a title, register a patron and place a hold. Follow the actual messages and see the daily sheet change. [Run the local demo](docs/architecture/demo.md#run-the-demo)

Both apps port the MIT-licensed Java library example by Jakub Pilimon and Bartłomiej Słota. The pilot also covers adding a copy and placing a hold. [Original Java project](https://github.com/ddd-by-examples/library)

**A ten-minute tour**

1. See how the catalogue and lending modules fit together in the [architecture overview](docs/architecture/README.md).
2. Follow a real error from a failed check to the rule it broke in the [verification guide](docs/verification/README.md#reading-a-failure).
3. Read [finding F2 in the Java comparison](docs/java-reference/README.md#findings). In the original, canceling the second hold made the book available even though the first patron still held it.

**Use this in another project.** Read the [principles](PRINCIPLES.md), copy the [starter](starter/README.md), and choose one interaction from the [contract guide](docs/contract-format.md).

## Where the code is

Find a file or scenario test in the [generated repository map](docs/repo-map.md).

Everything is on `main`; work arrives through reviewed pull requests, and no other branch is long-lived.

| Part | Where | Entry point |
|---|---|---|
| Node/TypeScript app | [`apps/node/src`](apps/node/src) (modules `catalogue`, `lending`; `commons`) | [`main.ts`](apps/node/src/main.ts): `createLibrary(...)` returns the app (`catalogue`, `lending`, `http`, `listen`, `drain`, `close`) |
| Node tests | [`apps/node/test`](apps/node/test) (`node --test`) | [`test/flows/`](apps/node/test/flows) runs each pilot flow end to end |
| C#/.NET app | [`apps/dotnet/src`](apps/dotnet/src): projects `Library.Commons`, `Library.Catalogue`, `Library.Lending`, `Library` | [`Library/Main.cs`](apps/dotnet/src/Library/Main.cs): `LibraryMain.CreateLibrary(LibraryDependencies)` returns a `LibraryApp` (`Catalogue`, `Lending`, `Drain`, `Dispose`) |
| C# tests | [`apps/dotnet/tests/Library.Tests`](apps/dotnet/tests/Library.Tests) (MSTest on Microsoft.Testing.Platform) | [`Flows/`](apps/dotnet/tests/Library.Tests/Flows) and [`Scenarios/`](apps/dotnet/tests/Library.Tests/Scenarios), named after the Node tests |
| Contracts (diagrams) | [`docs/architecture`](docs/architecture) | [`modules.md`](docs/architecture/modules.md), `layers.md`, `events.md`, `data.md`, [`flows/`](docs/architecture/flows) |
| Gates | [`tools/verify`](tools/verify) | [`all.ts`](tools/verify/all.ts) runs the source checks. The [verification guide](docs/verification/README.md#gates) also lists the separate checks |

## Why this exists

When code gets cheap to write, verification becomes the bottleneck. This project is a small,
complete example of a **paved road** for a modular monolith: bounded contexts found by Event
Storming, contracts kept as diagrams, gates that hold the code to them, and event plumbing
(outbox, idempotent handlers, retries, dead letters, replay) that a product team gets for free.

## Evidence so far

Whether rules and tests-first make a low-cost model (DeepSeek) write code we keep (D19): across the
J07 jobs so far, 552 worker lines had no finding above P3 at their first review, for USD 1.18 of model
requests; across the C# port (P9), 0.37 findings per 100 lines. The per-phase summary, its baseline
and every job are in [the worker page](docs/experiments/worker.md#summary-per-phase); updated by hand.

## All documents

| Document | Answers |
|---|---|
| [AGENTS.md](AGENTS.md) | For an AI agent: the layout, the rules, the commands, where to look first |
| [Plan](docs/00-plan.md) | Phases, the pilot slice and how it is measured |
| [Engineering approach](docs/engineering-approach.md) | Each principle, and the gate or review that holds the code to it |
| [Event Storming](docs/domain/event-storming.md) | What happens in a library; where the boundary is |
| [Architecture](docs/architecture/README.md) | C4 views and the architecture contracts |
| [Verification](docs/verification/README.md) | Gates, how each can fail, the test layers |
| [Code standards](docs/code-standards.md) | What every change is held to, by the gates and by review |
| [Java reference](docs/java-reference/README.md) | Scenarios to reproduce, and findings in the original |
| [Experiments](docs/experiments/README.md) | Worker VM, model costs and verifier budget |
| [Decisions](docs/adr/) and [log](docs/decisions-log.md) | Architecture decisions and who made them |

## Commands

```sh
npm ci --ignore-scripts            # the one dev dependency, typescript 6.0.3
npm test                           # Node tests (node --test)
npm run verify                     # gates G1-G4, G6 and G8, and the C# extractor and test-name parity
npm run typecheck                  # tsc --strict
```

The C# app builds with the reviewed .NET SDK 10.0.404 and a local feed of exactly the pinned packages;
CI's `dotnet` job (`.github/workflows/ci.yml`) is the reference command line. In short, from `apps/dotnet`:

```sh
node tools/verify/dotnet-build-files.ts        # from the repository root: the build files are gated first
dotnet build tests/Library.Tests/Library.Tests.csproj -c Release --configfile NuGet.Config -p:RestoreLockedMode=true
dotnet exec <artifacts>/bin/Library.Tests/release/Library.Tests.dll   # the exact count is in tools/verify/expected-tests.json
```

The [local lending desk](docs/architecture/demo.md) runs the catalogue, copy, patron, hold and daily-sheet actions against either backend. The [demo plan](docs/00-plan.md#the-demo-on-cloudflare-d41-d48) tracks the public deployment.

## Credits

Domain model, rules, Event Storming material and test scenarios come from the original authors
(MIT, see `LICENSE-original`). The port, the gates and these docs are new work, also under MIT
(`LICENSE`).
