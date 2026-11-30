# Broken: a sequence contract must be named flow

```mermaid
sequenceDiagram
  %% contract: place-on-hold
  %% test: sequence-not-flow
  actor Member
  participant patron
  Member->>patron: PlaceOnHold
```
