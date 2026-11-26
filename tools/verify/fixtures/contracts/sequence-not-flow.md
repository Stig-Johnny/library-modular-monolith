# Broken: a sequence contract must be named flow

```mermaid
sequenceDiagram
  %% contract: place-on-hold
  %% test: test/flows/place-on-hold.test.ts
  actor Member
  participant patron
  Member->>patron: PlaceOnHold
```
