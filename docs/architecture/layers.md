---
title: "Contract: layers (G2)"
status: reviewed 2026-11-26
---

# Layers

G2 applies this inside every component. An import between layers that is not an edge fails.

```mermaid
flowchart LR
  %% contract: layers
  application --> domain
  infrastructure --> application
  infrastructure --> domain
  web --> application
  web --> domain
```

| Layer | Contains | Built-ins allowed |
|---|---|---|
| `domain/` | Aggregates, value objects, events, policies; pure functions | none |
| `application/` | Use cases, commands, the ports they need | none |
| `infrastructure/` | Repositories, port implementations, handler wiring | `node:sqlite` via the module's database factory only |
| `web/` | HTTP adapter (`patronprofile` only) | `node:http` |
| `main.ts` (the composition root, no layer) | Wiring both modules; the G5 flow log writer | `node:fs` only (D46) |

The original's equivalent ArchUnit test has three rules for a `ui` package that does not exist (its
web package is `web`), so they check nothing (F9). G2 names the real folders.
