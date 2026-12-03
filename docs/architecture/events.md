---
title: "Contract: event flow (G3)"
status: reviewed 2026-11-26
---

# Event flow

`component --> Event` means the component publishes it; `Event --> component` means the component
handles it. G3 compares this with each module's `module.ts` manifest and, at start-up, with the
handlers actually registered; at publish time the bus refuses an event the manifest does not list
for the publisher it names. Both ports also check which source file requests each publisher.
The [publisher grants](../../tools/verify/config/library.json) pair each wiring file with its module and component.

```mermaid
flowchart LR
  %% contract: events
  catalogue --> BookInstanceAddedToCatalogue{{BookInstanceAddedToCatalogue}}
  BookInstanceAddedToCatalogue --> book

  patron --> PatronCreated{{PatronCreated}}

  patron --> BookPlacedOnHold{{BookPlacedOnHold}}
  BookPlacedOnHold --> book
  BookPlacedOnHold --> dailysheet

  patron --> BookHoldCanceled{{BookHoldCanceled}}
  BookHoldCanceled --> book
  BookHoldCanceled --> dailysheet

  patron --> BookCheckedOut{{BookCheckedOut}}
  BookCheckedOut --> book
  BookCheckedOut --> dailysheet

  patron --> BookReturned{{BookReturned}}
  BookReturned --> book
  BookReturned --> dailysheet

  patron --> BookHoldExpired{{BookHoldExpired}}
  BookHoldExpired --> book
  BookHoldExpired --> dailysheet

  patron --> OverdueCheckoutRegistered{{OverdueCheckoutRegistered}}
  OverdueCheckoutRegistered --> dailysheet

  book --> BookDuplicateHoldFound{{BookDuplicateHoldFound}}
  BookDuplicateHoldFound --> patron

  patron --> MaximumNumberOfHoldsReached{{MaximumNumberOfHoldsReached}}
  patron --> BookHoldFailed{{BookHoldFailed}}
  patron --> BookHoldCancelingFailed{{BookHoldCancelingFailed}}
  patron --> BookCheckingOutFailed{{BookCheckingOutFailed}}
```

- Events without a handler are published on purpose: they feed audit and metrics (rejections by
  reason). In the original, the three failure events are never published, because the patron
  repository throws before publishing (F1).
- `BookHoldCanceled` carries a `reason`: `patron` or `duplicate`. The duplicate case comes from
  the compensation command in the [duplicate-hold flow](flows/duplicate-hold.md).
- Every event carries `eventId`, `type`, `schemaVersion`, `occurredAt`, `aggregateId`,
  `causationId` and `correlationId` (ADR 0006).
- Changes from the original: catalogue's event is actually delivered (F6), the sheet handles
  cancellations (F4), `BookReturned` gets a producer (F8), overdue registration is recorded once
  (F5), and the `MaximumNumberOhHoldsReached` typo is fixed (F11).
