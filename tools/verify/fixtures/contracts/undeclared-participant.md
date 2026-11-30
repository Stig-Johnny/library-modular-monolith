# Broken: message targets an undeclared participant

```mermaid
sequenceDiagram
  %% contract: flow
  %% test: undeclared-participant
  actor Member
  participant book
  Member->>ghost: Do
```
