---
title: "Flow: Placing a book on hold"
status: reviewed 2026-11-26
pilot: yes
---

# Placing a book on hold

```mermaid
sequenceDiagram
  %% contract: flow
  %% test: test/flows/place-on-hold.test.ts
  actor Member
  participant patronprofile
  participant patron
  participant book
  participant dailysheet
  Member->>patronprofile: POST /profiles/{patronId}/holds
  patronprofile->>patron: PlaceOnHold
  patron->>book: FindAvailableBook
  patron-->>book: BookPlacedOnHold
  patron-->>dailysheet: BookPlacedOnHold
```

**Final state:** the patron has the hold; the book is on hold by that patron until the hold's end;
the sheet shows the hold active. A rejected hold returns `422` with the policy's reason. (In the
original a rejection returns `500` because of F1; without F1 it would return `200`, F7.)
