# Local hold demo

The sample has one circulating copy and one regular patron. The page places a three-day hold through the library’s existing HTTP route. The demo adapter lives at the composition boundary and uses the same recorder and flow comparison as CI.

```mermaid
sequenceDiagram
  actor Reader
  participant Page
  participant Adapter as Demo adapter
  participant Library
  Reader->>Page: Place hold
  Page->>Adapter: POST /profiles/{patronId}/holds
  Adapter->>Library: Forward the hold and deliver pending events
  Library-->>Adapter: Hold result
  Adapter-->>Page: HTTP status and body
  Page->>Adapter: GET /demo/sample
  Adapter-->>Page: Recorded messages, diagram comparison and current state
```

[The shared place-on-hold diagram](flows/place-on-hold.md) defines the messages inside the library. One local process owns one sample. Starting a fresh sample replaces its in-memory databases.
