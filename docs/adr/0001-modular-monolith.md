---
title: "ADR 0001: One deployable, modules per bounded context"
status: accepted (Claude as owner, 2026-11-26; owner may overrule)
date: 2026-11-26
---

# ADR 0001: One deployable, modules per bounded context

## Context

The library domain has two bounded contexts, **Catalogue** and **Lending**, found by Event Storming
in the original project. They change for different reasons and speak different languages: in
Catalogue a book is a title with an ISBN; in Lending a book is a copy that can be available, on hold
or checked out.

## Decision

- Ship **one Node process** with **one module per bounded context**: `catalogue` and `lending`.
- Each module exposes **one public entry point** (`index.ts`) and a **manifest** (`module.ts`)
  declaring what it publishes and subscribes to. Everything else is internal.
- Modules communicate through **domain events** on an in-process bus, delivered through a
  per-module **outbox**. No module calls another module's internals or reads its data.
- Inside a component, code is **hexagonal**: `domain/` (pure), `application/` (use cases, ports),
  `infrastructure/` (SQLite adapters, port implementations) and `web/` (HTTP), see [layers](../architecture/layers.md).

## Consequences

- Transactions stay inside one module; cross-module consistency is eventual, as in the original.
- A module can later become a service: its events already cross a boundary, and its data is
  already separate ([ADR 0003](0003-database-per-module.md)).
- Cost: everything deploys together; one bad module can take the process down. Several instances
  of the one process can run side by side (P7), which is why event handling is idempotent and the
  `books` row is version-guarded.
