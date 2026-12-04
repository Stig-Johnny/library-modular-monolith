---
title: Domain — Event Storming of the library
status: reviewed 2026-11-26
date: 2026-11-26
source: ddd-by-examples/library @ 5225ff7 (README domain description, docs/big-picture.md, docs/design-level.md, and the code)
---

# Event Storming

This is the original project's Big Picture and Design Level Event Storming, redrawn from its docs and
**checked against its code**. Where the code and the docs disagree, the code wins and the
difference is marked as a hotspot.

## Legend

```mermaid
flowchart LR
  %% illustrative: owner=lead; checked_on=2026-11-26; review_by=2027-02-24
  A([Actor]):::actor --> C[Command]:::command --> G[[Aggregate]]:::aggregate --> E{{Event}}:::event --> P>Policy]:::policy
  R[(Read model)]:::read
  H[/Hotspot/]:::hotspot
  classDef actor fill:#ffe066,stroke:#7a5c00,color:#000
  classDef command fill:#74c0fc,stroke:#1c4f80,color:#000
  classDef aggregate fill:#fff3bf,stroke:#7a5c00,color:#000
  classDef event fill:#ffa94d,stroke:#8a4b00,color:#000
  classDef policy fill:#d0bfff,stroke:#4b2a99,color:#000
  classDef read fill:#8ce99a,stroke:#1f6b2e,color:#000
  classDef hotspot fill:#ff8787,stroke:#8a1c1c,color:#000
```

## Ubiquitous language

| Term | Meaning | Context |
|---|---|---|
| Book (catalogue) | A title identified by ISBN, with title and author | Catalogue |
| Book instance | One physical copy of a catalogue book, **circulating** or **restricted** | Catalogue |
| Book (lending) | A copy as lending sees it: **available**, **on hold** or **checked out**, at a library branch | Lending |
| Patron | A library user, **regular** or **researcher** | Lending |
| Hold | A patron's reservation of an available book. **Close-ended** (expires after N days) or **open-ended** (until checkout; researchers only) | Lending |
| Checkout | A patron has the book; at most 60 days | Lending |
| Overdue checkout | A checkout past its end date, registered per branch | Lending |
| Daily sheet | The list of holds to expire and checkouts to mark overdue, processed at the start of a day | Lending |
| Patron profile | One patron's current holds and checkouts | Lending |
| Duplicate hold | Two patrons hold the same copy, possible only while the lending view of the book is stale | Lending |

## Big picture: where the boundary is

The language changes between adding books and lending them. In Catalogue a book is a title; in
Lending a book is a copy with a state. The one event that crosses is `BookInstanceAddedToCatalogue`.

```mermaid
flowchart LR
  %% illustrative: owner=lead; checked_on=2026-11-26; review_by=2027-02-24
  subgraph Catalogue
    L([Librarian]):::actor --> AB[Add book]:::command --> E1{{Book added to catalogue}}:::event
    L --> AI[Add book instance]:::command --> E2{{Book instance added to catalogue}}:::event
  end
  subgraph Lending
    E2 --> P1>When an instance is added, make the copy available for lending]:::policy --> E3{{Book available}}:::event
    E3 --> E4{{Book placed on hold}}:::event --> E5{{Book checked out}}:::event --> E6{{Book returned}}:::event
    E4 --> E7{{Book hold canceled}}:::event
    E4 --> E8{{Book hold expired}}:::event
    E5 --> E9{{Overdue checkout registered}}:::event
  end
  classDef actor fill:#ffe066,stroke:#7a5c00,color:#000
  classDef command fill:#74c0fc,stroke:#1c4f80,color:#000
  classDef event fill:#ffa94d,stroke:#8a4b00,color:#000
  classDef policy fill:#d0bfff,stroke:#4b2a99,color:#000
```

`Book added to catalogue` is a process step in the original's Event Storming; in its code adding a
book publishes no event. Only the instance event exists.

## Process: placing a book on hold

```mermaid
flowchart LR
  %% illustrative: owner=lead; checked_on=2026-11-26; review_by=2027-02-24
  PT([Patron]):::actor --> PV[(Patron profile)]:::read
  PT --> C[Place on hold: book, branch, days or open-ended]:::command --> PA[[Patron]]:::aggregate
  PA --> R1>Restricted book: researcher only]:::policy
  PA --> R2>Two or more overdue checkouts at this branch: reject]:::policy
  PA --> R3>Regular patron: at most five holds]:::policy
  PA --> R4>Open-ended hold: researcher only]:::policy
  PA --> OK{{Book placed on hold}}:::event
  PA --> NO{{Book hold failed}}:::event
  PA --> MX{{Maximum number of holds reached}}:::event
  OK --> BK[[Book]]:::aggregate --> ON{{Book is on hold}}:::event
  OK --> DS[(Daily sheet: holds)]:::read
  MX --> H1[/Nobody reacts to this event in the original/]:::hotspot
  classDef actor fill:#ffe066,stroke:#7a5c00,color:#000
  classDef command fill:#74c0fc,stroke:#1c4f80,color:#000
  classDef aggregate fill:#fff3bf,stroke:#7a5c00,color:#000
  classDef event fill:#ffa94d,stroke:#8a4b00,color:#000
  classDef policy fill:#d0bfff,stroke:#4b2a99,color:#000
  classDef read fill:#8ce99a,stroke:#1f6b2e,color:#000
  classDef hotspot fill:#ff8787,stroke:#8a1c1c,color:#000
```

The four policies run in this order, and the first rejection wins:

| # | Policy | Rejects when | Reason |
|---|---|---|---|
| 1 | Only researchers hold restricted books | Book restricted, patron regular | "Regular patrons cannot hold restricted books" |
| 2 | Overdue checkouts | Patron has **≥ 2** overdue checkouts at the book's branch (any patron type) | "cannot place on hold when there are overdue checkouts" |
| 3 | Maximum holds | Patron regular and already has **≥ 5** holds | "patron cannot hold more books" |
| 4 | Open-ended holds | Patron regular and the hold is open-ended | "regular patron cannot place open ended holds" |

The original README says "more than two" overdue checkouts. The code and its tests reject at two.
We follow the code.

## Process: duplicate hold

```mermaid
flowchart LR
  %% illustrative: owner=lead; checked_on=2026-11-26; review_by=2027-02-24
  OK1{{Book placed on hold by patron A}}:::event --> BK[[Book]]:::aggregate --> ON{{Book is on hold by A}}:::event
  OK2{{Book placed on hold by patron B, from a stale view}}:::event --> BK
  BK --> DUP{{Book duplicate hold found: first A, second B}}:::event
  DUP --> P>When a duplicate hold is found, cancel the second patron's hold]:::policy
  P --> C[Cancel duplicate hold for B]:::command --> PA[[Patron B]]:::aggregate --> CAN{{Book hold canceled for B}}:::event
  CAN --> H1[/Original: the book becomes available although A still holds it, F2/]:::hotspot
  classDef command fill:#74c0fc,stroke:#1c4f80,color:#000
  classDef aggregate fill:#fff3bf,stroke:#7a5c00,color:#000
  classDef event fill:#ffa94d,stroke:#8a4b00,color:#000
  classDef policy fill:#d0bfff,stroke:#4b2a99,color:#000
  classDef hotspot fill:#ff8787,stroke:#8a1c1c,color:#000
```

A duplicate can only happen while Lending's view of the book is behind, for example when event
delivery lags. Detection is in the Book aggregate; the reaction is a policy on the patron side.
Optimistic locking (a version per Book) stops two concurrent writers from both winning.

## Other hotspots on the board

| Hotspot | Finding |
|---|---|
| Nothing produces `Book returned`; checkout has no HTTP route | F8 |
| Nothing triggers the daily sheet at the start of a day; a second run repeats overdue registrations | F5 |
| The sheet never records a cancelled hold | F4 |

## From Event Storming to modules

| Cluster on the board | Becomes | Why |
|---|---|---|
| Adding books and instances | Module **catalogue** | Own language (ISBN, title, author), own data, changes for librarians' reasons |
| Everything after "instance added" | Module **lending** | Shared language of holds and checkouts; the aggregates react to each other's events |
| Patron decisions and policies | Lending component **patron** | Owns the rules; every lending event starts here |
| Copy state and duplicate detection | Lending component **book** | Reacts to patron events; guards the copy |
| Holds to expire, checkouts to overdue | Lending component **dailysheet** | A read model with its own tables, fed by patron events |
| One patron's holds and checkouts, HTTP | Lending component **patronprofile** | A query view plus the HTTP entry point |

Each hotspot is a finding in [Java reference](../java-reference/README.md#findings).
