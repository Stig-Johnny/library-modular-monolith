# Local hold demo

The sample has one circulating copy and one regular patron. The page places a three-day hold through the library’s existing HTTP route. The demo adapter lives at the composition boundary and uses the same recorder and flow comparison as CI.

```mermaid
sequenceDiagram
  actor Reader
  participant Page
  participant Adapter as Local demo server
  participant Node as Node library
  participant CSharp as C# HTTP host and library
  Reader->>Page: Choose a backend and place a hold
  Page->>Adapter: POST hold for the selected backend
  alt Node
    Adapter->>Node: Forward hold and drain the outbox
    Node-->>Adapter: HTTP result
  else C#
    Adapter->>CSharp: POST /profiles/{patronId}/holds
    CSharp-->>Adapter: HTTP result after outbox delivery
  end
  Adapter-->>Page: HTTP status and body
  Page->>Adapter: Fetch the selected sample
  Adapter-->>Page: Recorded messages, comparison and library records
```

[The shared place-on-hold diagram](flows/place-on-hold.md) defines the messages inside the library. Each backend owns its own sample. The demo server compares either backend’s real recording with the same diagram. Starting a fresh sample replaces its in-memory databases.

## Run the demo

In a Linux development VM with Node 24.22.3, run `node demo/live-hold.mjs` from the repository root and open its loopback URL to try Node.

To enable the backend switch, build the C# projects using the [reviewed SDK and local package feed](../../README.md). Run `dotnet exec <build-output>/Library.Demo.dll` in that VM. In a second terminal, start the page with the origin printed by the C# host:

```sh
node demo/live-hold.mjs --dotnet http://127.0.0.1:PORT
```

Open the page URL printed by Node. Select a backend, choose **Place hold**, then check the five recorded messages and the daily sheet. **New sample** resets only the selected backend.
