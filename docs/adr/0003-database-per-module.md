---
title: "ADR 0003: One database per module"
status: accepted (Claude as owner, 2026-11-26; owner may overrule)
date: 2026-11-26
---

# ADR 0003: One database per module

## Context

The most common way a modular monolith decays is a quick join across another module's tables.

## Decision

- Each module owns **one SQLite database file** (`data/catalogue.db`, `data/lending.db`) and its own
  migrations. A module receives only its own connection; there is no shared connection object.
- Cross-module data moves only as events. Lending keeps its own copy of what it needs from
  Catalogue (book id, type, branch), built from `BookInstanceAddedToCatalogue`. `LibraryBranchId`
  lives in `commons`, because both contexts use it.
- Enforcement is in two places, detailed in [data.md](../architecture/data.md): a per-owner SQL
  capability that checks every statement at runtime, and gate G4 statically.

## Consequences

- SQLite *can* attach another database file, so separate files alone do not make a cross-module join
  impossible. The guarantee is a convention enforced twice: by the gate and by the connection
  wrapper, and a test proves both reject an `ATTACH`.
- Production path: PostgreSQL with **one schema and one role per module**, each role granted only
  its own schema. There the database itself enforces the rule.
- `node:sqlite` is marked experimental in Node 24/25; acceptable for the pilot. Storage sits behind
  repository ports, so the PostgreSQL adapter (P7) replaces it without touching domain code.
