---
title: "ADR 0007: One app per language, one set of contracts"
status: superseded in part by D54 (no Java app); accepted (owner, 2026-11-28: "apps/node, apps/dotnet, apps/java (Recommended)")
superseded_by: D54
date: 2026-11-28
---

# ADR 0007: One app per language, one set of contracts

## Context

The repository exists to show that the same diagrams can hold code to account in more than one
language (D14, D23: a Node, a .NET and a Java port of the same slice, all built by the worker under
the same gates). With the Node code at the root, it looked like the app rather than one port of
three.

## Decision

```
docs/architecture/   the one set of contracts (Mermaid); every app is checked against it
apps/
  node/              the TypeScript port: src/, test/ (moved here unchanged)
  dotnet/            the C# port (P9)
  java/              the Java port (P10; none since D54: P10 reads the original Java only)
tools/verify/        the checker: the contract parser, one extractor per language that turns its app
                     into the same neutral model (modules, components, layers, events, tables), and
                     one comparer that reports design vs code per app
```

- Each app keeps its language's own conventions inside its directory (a .NET solution, Java
  packages), and maps them onto the same modules, components and layers the contracts name.
- The root `package.json` and `typescript` serve both the Node app and the checker, which is written
  in TypeScript; each other app brings only the toolchain its own security review approved.
- CI checks each app on its own (its tests, the gates, its type system) and reports design vs code for
  every app against the same contracts.

## Consequences

- One place to change the design; every port fails the build when it drifts from it.
- The checker gains an extractor per language. Language-specific checks (the clone gate, the code
  standards gate) get a counterpart per language or stay Node-only, recorded per gate in the
  verification page.
- Paths in older review records (`docs/reviews/`) name `src/...` as they were then; they are history
  and are not rewritten.
