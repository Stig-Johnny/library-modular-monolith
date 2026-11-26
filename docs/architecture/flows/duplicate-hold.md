---
title: "Flow: Duplicate hold detected and compensated"
status: reviewed 2026-11-26
pilot: yes
---

# Duplicate hold detected and compensated

```mermaid
sequenceDiagram
  %% contract: flow
  %% test: test/flows/duplicate-hold.test.ts
  actor Member
  participant patron
  participant book
  participant dailysheet
  Member->>patron: PlaceOnHold
  patron->>book: FindAvailableBook
  Member->>patron: PlaceOnHold
  patron->>book: FindAvailableBook
  patron-->>book: BookPlacedOnHold
  patron-->>dailysheet: BookPlacedOnHold
  patron-->>book: BookPlacedOnHold
  patron-->>dailysheet: BookPlacedOnHold
  book-->>patron: BookDuplicateHoldFound
  patron->>patron: CancelDuplicateHold
  patron-->>book: BookHoldCanceled
  patron-->>dailysheet: BookHoldCanceled
```

Patrons A and B both place a hold while the dispatcher is paused, so both decisions saw the book as
available. This is deterministic: no race is needed to produce a duplicate. `book` turns A's event into *on hold by A* and answers B's with
`BookDuplicateHoldFound(first: A, second: B)`. A policy in `patron` issues
`CancelDuplicateHold` for B, which removes B's hold from B's own record (no query to `book`:
it is B's hold that is wrong, not the book) and publishes `BookHoldCanceled(reason: duplicate)`.
`book` ignores it, because the book is held by A.

**Final state:** the book is on hold by A; A has the hold, B has none; the sheet shows A active and
B canceled. In the original the book ends up *available* although A still holds it (F2).
