# Broken: message targets an undeclared participant

```mermaid
sequenceDiagram
  %% contract: flow
  %% test: test/flows/undeclared.test.ts
  actor Member
  participant book
  Member->>ghost: Do
```
