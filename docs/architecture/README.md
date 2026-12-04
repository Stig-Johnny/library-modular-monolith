---
title: Architecture
status: reviewed 2026-11-26
---

# Architecture

Start with the system context, then the two ways to run the library. CI checks the container view against the shipped apps and their entry-point files.

## C4 level 1: system context

```mermaid
flowchart TB
  %% illustrative: owner=lead; checked_on=2026-11-26; review_by=2027-02-24
  regular([Regular patron]) -- "places and cancels holds, checks out, views profile" --> app
  researcher([Researcher patron]) -- "same, plus restricted books and open-ended holds" --> app
  librarian([Librarian]) -- "adds books and book instances" --> app
  app[Library system]
```

No external systems: the original has none either (fees and notifications are out of scope).

## C4 level 2: containers

Run either implementation. Each runs the catalogue and lending modules in one process, with an in-process event bus and a SQLite file per module. The app boxes show the files that wire those modules together.

```mermaid
flowchart TB
  %% contract: containers
  node["Node 24<br/>apps/node/src/main.ts"]
  dotnet["C# / .NET 10<br/>apps/dotnet/src/Library/Main.cs"]
  node --> catalogueDb[(catalogue.db)]
  node --> lendingDb[(lending.db)]
  dotnet --> catalogueDb
  dotnet --> lendingDb
```

Open [`createLibrary`](../../apps/node/src/main.ts) or [`LibraryMain.CreateLibrary`](../../apps/dotnet/src/Library/Main.cs) to follow startup.

## C4 level 3: the contracts

Each contract has a gate. G1 checks [modules and components](modules.md), G2 checks [layers](layers.md),
G3 checks [event flow](events.md), and G4 checks [data ownership](data.md).

<!-- generated:architecture-flows -->
[Flows](flows/) (G5) has 7 sequence diagrams. The pilot covers 3 of them.
<!-- /generated:architecture-flows -->

See the [verification guide](../verification/README.md) for what each gate reads.

## Source layout this implies

```text
src/
  main.ts                          composition root: databases, bus, HTTP, scheduler
  commons/                         shared kernel: bus, outbox, Version, Result
  catalogue/
    index.ts                       public API + published language (event and value types)
    module.ts                      manifest: publishes / subscribes
    domain/ application/ infrastructure/
  lending/
    module.ts
    patron/        index.ts domain/ application/ infrastructure/
    book/          index.ts domain/ application/ infrastructure/
    dailysheet/    index.ts domain/ application/ infrastructure/
    patronprofile/ index.ts application/ web/
    index.ts                       composition root of the module (`root` in modules.md)
test/
  flows/                           one test per flow diagram (G5)
tools/verify/                      gates G1–G6, each with fixtures/ (G7 = tsc + node --test)
```

## Changing the architecture

1. Change the contract diagram first, in the same pull request as the code.
2. The diagram diff is the architecture review; it needs the owner's approval.
3. G1–G5 then hold the code to the new diagram.
