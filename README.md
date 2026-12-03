# Library: a modular monolith in Node and C#

What happens when two patrons try to hold the same book? This project implements that scenario in Node/TypeScript and C#/.NET 10. Both apps use SQLite and follow the same sequence diagram. CI checks the messages they send, and the tests check who ends up holding the book. [See the duplicate-hold flow](docs/architecture/flows/duplicate-hold.md)

**Try it.** [Download the duplicate-hold replay](demo/duplicate-hold.html?raw=true) and open the HTML file in a browser. Choose Node or C# and follow a recorded run through the same diagram. The page works offline.

**Place a live hold.** In a Linux development VM with Node 24.22.3, run `node demo/live-hold.mjs` from the repository root and open its loopback URL inside that environment. Choose **Place hold** to see the actual messages and the resulting library records. **New sample** gives you a fresh copy and patron. The live page currently uses Node.

Both apps port the MIT-licensed Java library example by Jakub Pilimon and Bartłomiej Słota. The pilot also covers adding a copy and placing a hold. [Original Java project](https://github.com/ddd-by-examples/library)

**A ten-minute tour**

1. See how the catalogue and lending modules fit together in the [architecture overview](docs/architecture/README.md).
2. Follow a real error from a failed check to the rule it broke in the [verification guide](docs/verification/README.md#reading-a-failure).
3. Read [finding F2 in the Java comparison](docs/java-reference/README.md#findings). In the original, canceling the second hold made the book available even though the first patron still held it.

A sandboxed AI worker implements bounded jobs. The lead reviews every patch and records design decisions. The owner approves spending, credentials, infrastructure, third-party code and merges. [Worker guide](docs/worker.md) · [Decisions log](docs/decisions-log.md) · [Agent instructions](AGENTS.md)

## Where the code is

Everything is on `main`; work arrives through reviewed pull requests, and no other branch is long-lived.

| Part | Where | Entry point |
|---|---|---|
| Node/TypeScript app | [`apps/node/src`](apps/node/src) (modules `catalogue`, `lending`; `commons`) | [`main.ts`](apps/node/src/main.ts): `createLibrary(...)` returns the app (`catalogue`, `lending`, `http`, `listen`, `drain`, `close`) |
| Node tests | [`apps/node/test`](apps/node/test) (`node --test`) | [`test/flows/`](apps/node/test/flows) runs each pilot flow end to end |
| C#/.NET app | [`apps/dotnet/src`](apps/dotnet/src): projects `Library.Commons`, `Library.Catalogue`, `Library.Lending`, `Library` | [`Library/Main.cs`](apps/dotnet/src/Library/Main.cs): `LibraryMain.CreateLibrary(LibraryDependencies)` returns a `LibraryApp` (`Catalogue`, `Lending`, `Drain`, `Dispose`) |
| C# tests | [`apps/dotnet/tests/Library.Tests`](apps/dotnet/tests/Library.Tests) (MSTest on Microsoft.Testing.Platform) | [`Flows/`](apps/dotnet/tests/Library.Tests/Flows) and [`Scenarios/`](apps/dotnet/tests/Library.Tests/Scenarios), named after the Node tests |
| Contracts (diagrams) | [`docs/architecture`](docs/architecture) | [`modules.md`](docs/architecture/modules.md), `layers.md`, `events.md`, `data.md`, [`flows/`](docs/architecture/flows) |
| Gates | [`tools/verify`](tools/verify) | [`all.ts`](tools/verify/all.ts) runs every gate and the C# extractor |

## Why this exists

When code gets cheap to write, verification becomes the bottleneck. This project is a small,
complete example of a **paved road** for a modular monolith: bounded contexts found by Event
Storming, contracts kept as diagrams, gates that hold the code to them, and event plumbing
(outbox, idempotent handlers, retries, dead letters, replay) that a product team gets for free.

## Evidence so far

Whether rules and tests-first make a low-cost model (DeepSeek) write code we keep (D19): across the
J07 jobs so far, 552 worker lines had no finding above P3 at their first review, for USD 1.18 of model
requests; across the C# port (P9), 0.37 findings per 100 lines. The per-phase summary, its baseline
and every job are in [the worker page](docs/worker.md#summary-per-phase); updated by hand.

## All documents

| Document | Answers |
|---|---|
| [AGENTS.md](AGENTS.md) | For an AI agent: the layout, the rules, the commands, where to look first |
| [Plan](docs/00-plan.md) | Phases, the pilot slice and how it is measured |
| [Engineering approach](docs/engineering-approach.md) | Each principle, and the gate or review that holds the code to it |
| [Event Storming](docs/domain/event-storming.md) | What happens in a library; where the boundary is |
| [Architecture](docs/architecture/README.md) | C4 views and the five contracts |
| [Verification](docs/verification/README.md) | Gates G1–G8, how each can fail, the test layers |
| [Code standards](docs/code-standards.md) | What every change is held to, by the gates and by review |
| [Java reference](docs/java-reference/README.md) | Scenarios to reproduce, and findings in the original |
| [Worker](docs/worker.md) | How the AI worker is bounded, and what each job records |
| [Decisions](docs/adr/) and [log](docs/decisions-log.md) | ADRs 0001–0007, and who decided what |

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

There is no server to start yet: `createLibrary` (Node) and `CreateLibrary` (C#) build the app, which the
flow tests drive. Node serves one HTTP route so far, `POST /profiles/{patronId}/holds` (J07-3); the demo's
other routes and its server come with the Cloudflare demo ([plan](docs/00-plan.md#the-demo-on-cloudflare-d41-d48)).

## Credits

Domain model, rules, Event Storming material and test scenarios come from the original authors
(MIT, see `LICENSE-original`). The port, the gates and these docs are new work, also under MIT
(`LICENSE`).
