---
title: "Flow: Expiring holds at the start of a day"
status: reviewed 2026-11-26
pilot: no
---

# Expiring holds at the start of a day

```mermaid
sequenceDiagram
  %% contract: flow
  %% test: test/flows/expire-holds.test.ts
  actor Scheduler
  participant patron
  participant dailysheet
  participant book
  Scheduler->>patron: ExpireHolds
  patron->>dailysheet: HoldsToExpire
  patron-->>book: BookHoldExpired
  patron-->>dailysheet: BookHoldExpired
```

A daily scheduler in `main` runs this; the original has no trigger (F5). Open-ended holds never
expire.
