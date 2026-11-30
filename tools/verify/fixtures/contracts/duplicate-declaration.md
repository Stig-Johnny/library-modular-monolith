# Broken: the same participant is declared twice

```mermaid
sequenceDiagram
  %% contract: flow
  %% test: duplicate-declaration
  actor Member
  participant book
  participant book
  Member->>book: Do
```
