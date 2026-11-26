# Broken: a message is sent by an undeclared participant

```mermaid
sequenceDiagram
  %% contract: flow
  %% test: test/flows/undeclared-sender.test.ts
  actor Member
  participant book
  ghost->>book: Do
```
