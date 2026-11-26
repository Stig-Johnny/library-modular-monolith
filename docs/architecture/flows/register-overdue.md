---
title: "Flow: Registering overdue checkouts"
status: reviewed 2026-11-26
pilot: no
---

# Registering overdue checkouts

```mermaid
sequenceDiagram
  %% contract: flow
  %% test: test/flows/register-overdue.test.ts
  actor Scheduler
  participant patron
  participant dailysheet
  Scheduler->>patron: RegisterOverdueCheckouts
  patron->>dailysheet: CheckoutsToOverdue
  patron-->>dailysheet: OverdueCheckoutRegistered
```

The sheet marks each checkout as registered, so the next run skips it; the original would register
it again (F5).
