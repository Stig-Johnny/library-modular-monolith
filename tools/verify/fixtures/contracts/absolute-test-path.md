# Broken: the test path is absolute

```mermaid
sequenceDiagram
  %% contract: flow
  %% test: /test/flows/x.test.ts
  actor Member
  participant book
  Member->>book: Do
```
