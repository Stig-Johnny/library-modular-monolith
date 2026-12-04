# Local lending desk

The sample has one circulating copy and one regular patron. The page places a three-day hold through the library’s existing HTTP route. The demo adapter lives at the composition boundary and uses the same recorder and flow comparison as CI.

```mermaid
sequenceDiagram
  %% illustrative: owner=lead; checked_on=2026-12-04; review_by=2027-03-04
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

To try your own title, enter its title, author and ten-character ISBN under **Catalogue a title**. Add a circulating copy, register a patron and place a hold. The copy and hold panels compare the actual messages with their diagrams. The daily sheet shows the selected backend’s records. Switching backends lets you repeat the same scenario with a separate library.

## Catalogue to daily sheet

The catalogue scenario starts with a title the reader chooses. The selected backend owns the catalogue, patrons, copies and daily sheet for that sample.

```mermaid
sequenceDiagram
  %% illustrative: owner=lead; checked_on=2026-12-04; review_by=2027-03-04
  actor Reader
  participant Page
  participant API as Selected demo adapter
  participant Catalogue
  participant Lending
  Reader->>Page: Enter a title and author
  Page->>API: Add title, then add a circulating copy
  API->>Catalogue: AddBook, AddBookInstance
  Catalogue-->>Lending: BookInstanceAddedToCatalogue
  Page->>API: Register a patron
  API->>Lending: CreatePatron
  Page->>API: Place a hold for that patron and copy
  API->>Lending: Handle hold and drain the outbox
  API-->>Page: Stream recorded messages
  Page->>API: Read the daily sheet
  API-->>Page: Holds from lending
```

| HTTP request | Result from the selected backend |
|---|---|
| POST `/demo/books` with `isbn`, `title`, `author` | Adds a title through the catalogue |
| POST `/demo/copies` with `isbn`, `libraryBranchId` | Adds a circulating copy, drains deliveries, returns its ID and selects it |
| POST `/demo/patrons` with `patronType` | Registers and selects the new patron |
| POST `/profiles/{patronId}/holds` | Places a hold through the existing library route |
| GET `/demo/sheet` | Reads the daily-sheet rows from lending |
| GET `/demo/events` | Opens a server-sent event stream for the selected backend |

The page compares the copy and hold recordings with the [add-copy](flows/add-book-instance.md) and [hold](flows/place-on-hold.md) diagrams. The demo adapter owns browser selection and stream connections. The library owns the state and emits the messages.
