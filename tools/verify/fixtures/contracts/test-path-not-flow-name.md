# Broken: the third line names a test file, not a flow

```mermaid
sequenceDiagram
  %% contract: flow
  %% test: test/flows/test-path-not-flow-name.test.ts
  actor Member
  participant book
  Member->>book: Do
```
