# Broken: a message is sent by an undeclared participant

```mermaid
sequenceDiagram
  %% contract: flow
  %% test: undeclared-sender
  actor Member
  participant book
  ghost->>book: Do
```
