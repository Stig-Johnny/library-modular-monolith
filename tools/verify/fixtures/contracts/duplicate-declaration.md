# Broken: the same participant is declared twice

```mermaid
sequenceDiagram
  %% contract: flow
  %% test: test/flows/duplicate.test.ts
  actor Member
  participant book
  participant book
  Member->>book: Do
```
