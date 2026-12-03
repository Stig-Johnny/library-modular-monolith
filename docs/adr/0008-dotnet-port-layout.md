---
title: "ADR 0008: The .NET port has one project per module"
status: accepted (owner, 2026-11-29: "One project per module (Recommended)"; tests: "Lead writes scenarios first (Recommended)")
date: 2026-11-29
---

# ADR 0008: The .NET port has one project per module

## Context

P9 ports the pilot slice to C# under the same contracts (ADR 0007). In the Node app each module is a
folder with a face (`index.ts`), and gate G1 checks its imports against
[modules.md](../architecture/modules.md). C# can carry the same structure in two ways: namespaces in one
project, checked only by an extractor, or one project per module, where the compiler itself refuses a
reference the diagram does not have.

## Decision

```
apps/dotnet/
  src/Library/              main: the composition root (main.ts in the Node app)
  src/Library.Commons/      commons: bus, outbox, dispatcher, the SQL capability, shared values
  src/Library.Catalogue/    catalogue
  src/Library.Lending/      lending, with its components as namespaces
  tests/Library.Tests/      MSTest: scenario, flow and commons tests
```

- **Project references are the level-1 edges** of the modules diagram, exactly: `Library` references
  Catalogue, Lending and Commons; Catalogue references Commons; Lending references Catalogue and Commons.
  A missing edge cannot compile. The C# extractor (P9) reads the same references and reports design vs code
  for `modules`, as G1 does for the Node app.
- **A module's face is its public types.** Everything else is `internal`, so another project cannot
  reach past the face. The one exception is the test project (D38): a module other than Commons may grant
  `Library.Tests` its internals in a lead-written `TestAccess.cs`, so ported tests can reach a component's
  adapters as the Node tests do; no other project gets them. Catalogue's public types are its published language (`BookInstanceAddedToCatalogue`,
  `BookId`, `BookType`).
- **Lending's components are namespaces** (`Library.Lending.Patron`, `.Book`, `.DailySheet`,
  `.PatronProfile`). One project cannot keep them apart with `internal`, so the C# extractor checks the
  references between them against the lending-components diagram. Each component exposes its public types
  to its peers. For example, Book imports `using PatronId = Library.Lending.Patron.PatronId;`.
  One alias names one dependency. A qualified reference such as `Patron.PatronId` works too. Use these
  forms across component and domain boundaries. A file can import its own namespace, Commons or an allowed
  System namespace normally. The Lending composition root wires its own components' internal adapters.
  The application entry opens both module databases. Each database keeps its SQL capabilities internal to its own assembly.
- **Packages:** `Microsoft.Data.Sqlite` and the SQLitePCLRaw pin are referenced by Commons only, which
  holds the SQL capability (ADR 0003, ADR 0006). The test project references MSTest. Every project is a
  pinned build file with its own lock file (ADR 0005).
- **Tests (D35):** the lead writes the scenario tests (the S-ids of the scenario table) and the flow tests
  in C# before each worker job, with the same names and expected values as the Node tests. The worker
  writes the code that passes them, plus its own tests of the commons, which the lead reads. A gate will
  check that every Node scenario id has a C# test of the same name.

## Consequences

- The compiler enforces level 1, and the extractor checks the same edges, so a drift shows twice.
- Four production projects instead of one: each new project or package change is a lead build-files PR
  with new pins, in the repository gate and in the worker VM.
- Level 2 (components) rests on the extractor alone, as in the Node app.
