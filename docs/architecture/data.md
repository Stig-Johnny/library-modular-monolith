---
title: "Contract: data ownership (G4)"
status: reviewed 2026-11-26
---

# Data ownership

`module --> database` means only that module may open the file. `owner --> table` means only that
owner's SQL may name the table; the owner is a component, or the module itself for module-level
tables (outbox, receipts).

```mermaid
flowchart LR
  %% contract: data
  catalogue --> catalogue_db[(catalogue.db)]
  lending --> lending_db[(lending.db)]
  catalogue --> catalogue_book
  catalogue --> catalogue_book_instance
  catalogue --> catalogue_outbox
  patron --> patrons
  patron --> patron_holds
  patron --> patron_overdue_checkouts
  book --> books
  dailysheet --> dailysheet_holds
  dailysheet --> dailysheet_checkouts
  lending --> lending_outbox
  lending --> lending_receipts
  lending --> lending_dead_letters
```

How it is enforced, in two places:

1. **One factory per module** opens its database and hands each owner a capability. Owners can run
   SQL only through a tagged template (`` sql`...` ``); the capability tokenises every statement at
   runtime and rejects `ATTACH`, unknown tables and tables of another owner.
2. **G4, statically:** no `node:sqlite` import outside the factories, no `.exec(` or `.prepare(`
   outside them, and every tagged template is checked against this diagram. SQL G4 cannot analyse
   fails the gate.

Notes: `catalogue_book_instance` stores `book_type` and `library_branch_id`, which the original
does not persist. `patrons` and `books` carry a `version` column (the original versions Book only,
F10). `patronprofile` owns no table. In PostgreSQL (P7) the same diagram becomes one schema and one
role per module, and the database enforces it.

Schemas today: each factory creates its tables with `CREATE TABLE IF NOT EXISTS`, and every test and
demo session starts from an empty database, so there are no migrations yet. Plan step M1 adds them
before P7 (D47, ADR 0006).
