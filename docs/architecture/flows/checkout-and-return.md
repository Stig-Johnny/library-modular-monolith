---
title: "Flow: Checking out and returning a book"
status: reviewed 2026-11-26
pilot: no
---

# Checking out and returning a book

```mermaid
sequenceDiagram
  %% contract: flow
  %% test: test/flows/checkout-and-return.test.ts
  actor Member
  participant patron
  participant book
  participant dailysheet
  Member->>patron: CheckOutBook
  patron->>book: FindBookOnHold
  patron-->>book: BookCheckedOut
  patron-->>dailysheet: BookCheckedOut
  Member->>patron: ReturnBook
  patron->>book: FindCheckedOutBook
  patron-->>book: BookReturned
  patron-->>dailysheet: BookReturned
```

Checkout is limited to 60 days. `ReturnBook` is new and sits behind the `lending.returnBook`
flag: the original has the event and its handlers but nothing that produces it (F8).
