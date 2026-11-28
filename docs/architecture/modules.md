---
title: "Contract: modules and components (G1)"
status: reviewed 2026-11-26
---

# Modules and components

G1 compares these two diagrams with the resolved import graph of each app's `src/` (today `apps/node/src/`, ADR 0007). It fails on an import that
is not an edge, on any import past a module's or component's `index.ts`, and on any cycle.

## Level 1: modules

```mermaid
flowchart LR
  %% contract: modules
  main --> catalogue
  main --> lending
  main --> commons
  catalogue --> commons
  lending --> catalogue
  lending --> commons
```

- `commons` is the shared kernel: event bus, outbox, `Version`, `AggregateRootIsStale`, `Result`,
  and the `LibraryBranchId` value type that both contexts use. It imports nothing.
- `lending --> catalogue` reaches only Catalogue's published language in `catalogue/index.ts`:
  `BookInstanceAddedToCatalogue`, `BookId` and `BookType`. Catalogue never imports Lending.

## Level 2: components inside lending

```mermaid
flowchart LR
  %% contract: lending-components
  root --> patron
  root --> book
  root --> dailysheet
  root --> patronprofile
  book --> patron
  dailysheet --> patron
  patronprofile --> patron
  patronprofile --> dailysheet
  patron --> catalogue
  book --> catalogue
  dailysheet --> catalogue
  patronprofile --> catalogue
  patron --> commons
  book --> commons
  dailysheet --> commons
  patronprofile --> commons
```

`root` is `lending/index.ts`, the module's composition root. **`patron` depends on no other lending
component.** Where it needs something, it declares a port and the other component implements it:

| Port (declared in `patron`) | Implemented by | Replaces in the original |
|---|---|---|
| `FindAvailableBook`, `FindBookOnHold`, `FindCheckedOutBook` (patron-side views) | `book` | Patron importing Book's state classes: a `patron ⇄ book` cycle |
| `HoldsToExpire`, `CheckoutsToOverdue` | `dailysheet` | `patron.application` importing `DailySheet`: a `patron ⇄ dailysheet` cycle |

`patronprofile` queries `dailysheet` through its query API; in the original it reads the sheet
tables directly. The original's structure would fail G1 on all three points.
