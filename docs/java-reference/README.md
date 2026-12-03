---
title: Java reference — scenarios and findings
status: reviewed 2026-11-26 (fact-checked against the source)
source: ddd-by-examples/library @ 5225ff7 (read only; nothing was built or run)
---

# Java reference

The original is the specification. Paths below are relative to
`src/main/java/io/pillopl/library/` (main), `src/test/groovy/io/pillopl/library/` (unit specs) and
`src/integration-test/groovy/io/pillopl/library/` (integration tests, marked IT). Java packages map
to port folders one to one (`lending/patron/model` → `apps/node/src/lending/patron/domain`); Vavr's
`Either`/`Try` become `Result` unions; H2 becomes `node:sqlite`; Spock becomes `node:test`; ArchUnit
becomes gates G1 and G2.

## Scenarios the port must reproduce

The owner approves this table before a module is ported. Each Node test names its source.

| # | Source | Scenario | Expected in the port |
|---|---|---|---|
| S1 | `catalogue/BookTitleAuthorISBNTest` | Title and author non-empty; ISBN matches `^\d{9}[\d\|X]$` | Invalid input rejected, **including whitespace-only** title or author (F13) and an ISBN ending in `\|` (F14) |
| S2 | `catalogue/AddBookToCatalogueTest` | Instance for an unknown ISBN | Rejection |
| S3 | `lending/book/application/CreatingAvailableBookForLendingTest` | `BookInstanceAddedToCatalogue` arrives | Available copy in Lending, at the given branch |
| S4 | `lending/patron/model/RegularPatronRequestingRestrictedBooksTest` | Regular patron, restricted book | `BookHoldFailed`: "Regular patrons cannot hold restricted books" |
| S5 | `lending/patron/model/ResearcherPatronRequestingCirculatingBookTest` | Researcher holds a book | `BookPlacedOnHold` |
| S6 | `lending/patron/model/RegularPatronRequestingCirculatingBooksTest` | Regular patron with 5 holds asks for a 6th | `BookHoldFailed`: "patron cannot hold more books" |
| S7 | same | 2 overdue checkouts at the book's branch | `BookHoldFailed`: "cannot place on hold when there are overdue checkouts" |
| S8 | same | Overdue checkouts at another branch | Hold allowed |
| S9 | `lending/patron/model/PatronRequestingOpenEndedHoldTest` | Regular patron, open-ended hold | `BookHoldFailed`: "regular patron cannot place open ended holds" |
| S10 | same | Researcher, open-ended hold | `BookPlacedOnHold` with no end date |
| S11 | `lending/patron/model/PatronRequestingCloseEndedHoldTest` | Close-ended hold of N days | Ends N days after it starts; N is a whole number from 1 to 365 (D49: the original has no bound, and a hold of millions of days broke the patron's record) |
| S12 | `lending/patron/model/PatronRequestingLastPossibleHoldTest` | The hold that makes exactly 5 | `BookPlacedOnHold` plus `MaximumNumberOfHoldsReached(5)` |
| S13 | `lending/patron/model/PatronCancelingHoldTest` | Cancel own hold / a hold not held | `BookHoldCanceled` / `BookHoldCancelingFailed` |
| S14 | `lending/patron/model/PatronCheckingOutBookTest` | Check out a book held by the patron / by someone else | `BookCheckedOut` / `BookCheckingOutFailed` |
| S15 | same | Checkout of 1 to 60 days allowed; 0 or less rejected | As original, **plus** more than 60 rejected (untested in the original) |
| S16 | `lending/book/model/BookPlacingOnHoldTest` | Available book receives `BookPlacedOnHold` | On hold by that patron until the hold's end |
| S17 | `lending/book/model/Book{HoldCanceled,HoldExpired,CheckingOut,Returning}Test` | State transitions | As original, **plus** the patron check (F2) |
| S18 | `lending/book/application/DuplicateHoldFoundTest` | Book held by A receives B's `BookPlacedOnHold` | `BookDuplicateHoldFound(first A, second B)`; same patron twice → nothing. **Port addition** (review S-3, lead's ruling; approved by the owner with the J06 merge, #28, 2026-11-27): a patron placing a second hold on a copy they already hold is rejected ("patron already holds this book") and the rejection is published as `BookHoldFailed`, as every rejection is (F1) |
| S19 | `lending/patron/application/hold/HandleDuplicateHoldTest` | `BookDuplicateHoldFound` | Compensation for the second patron at the clock's time (`CancelDuplicateHold` in the port) |
| S20 | IT `lending/book/infrastructure/OptimisticLockingBookAggregateIT` | Save from a stale version | `AggregateRootIsStale`; stored version unchanged |
| S21 | `lending/dailysheet/model/{HoldsToExpire,CheckoutsToOverdue}SheetTest` | Sheets turn rows into events | One event per row |
| S22 | IT `lending/dailysheet/infrastructure/*IT` | Sheet tables follow events | Holds: active → canceled / expired / checked out; checkouts: checked out → returned |
| S23 | IT `lending/patronprofile/web/PatronProfileControllerIT` (JUnit) | The seven HTTP routes | Same routes and payloads; status codes per F7. Built so far (J07-3): `POST /profiles/{patronId}/holds` with the original's body fields (an unknown field is refused, any content type is read as JSON, and the patron id segment is used as sent, not URL-decoded), 200 on success, 422 with the policy's reason, 404 for an unknown patron or route, 405 for another method, 400 for malformed input; `libraryBranchId` is validated and not used, because lending takes the branch from its own copy of the book (ADR 0003) |
| S24 | IT `lending/eventspropagation/*IT` | Aggregates and read models agree after delivery | Patron, book and sheet agree |
| S25 | new | Two SQLite dispatchers compete for the lending writer | The contender receives `SQLITE_BUSY`, retries, and completes duplicate-hold compensation |
| S26 | new | Outbox crash points | Re-delivered; no double effect |

## Findings

From reading the code; the Java was not run. "Confirmed" means the code shows it directly; "likely"
means the outcome depends on runtime behaviour. Each finding gets a port test for the intended
behaviour, and all are fixed (decision D5).

| # | Finding | Where | Status |
|---|---|---|---|
| F1 | A policy rejection probably fails instead of returning a rejection: the patron repository has no case for `BookHoldFailed`, `BookCheckingOutFailed` or `BookHoldCancelingFailed`, so Vavr's `Match` throws before anything is published | `lending/patron/infrastructure/PatronDatabaseEntity.java:38-49`, `PatronsDatabaseRepository.java:42-45` | Confirmed by reading |
| F2 | After a duplicate hold, cancelling the second patron's hold makes the book **available** although the first patron still holds it: `findBookOnHold` ignores the patron id, and `BookOnHold`'s handlers never check the patron | `lending/book/infrastructure/BookDatabaseRepository.java:140-146`, `lending/book/model/BookOnHold.java:50-69` | Confirmed by reading |
| F3 | Open-ended holds fail: the hold's end is `null`, but the hold table's `till` is `NOT NULL` (hit first), `BookOnHold.holdTill` is non-null and the profile read model calls `.toInstant()` on it | `create_patron_db.sql:3`, `BookOnHold.java:34-35`, `PatronProfileReadModel.java:51-53` | Confirmed; exact failure point runtime-dependent |
| F4 | The daily sheet's `BookHoldCanceled` handler has no `@EventListener`, so it never runs; the `BookReturned` fallback insert names a column that does not exist and writes status `CHECKEDOUT` | `lending/dailysheet/infrastructure/SheetsReadModel.java:113, 174-183` | Confirmed |
| F5 | Nothing triggers expiring holds or registering overdue checkouts, and a second run would register the same overdue checkout again | `lending/patron/application/hold/ExpiringHolds.java`, `.../checkout/RegisteringOverdueCheckout.java` | Confirmed |
| F6 | Catalogue's event probably never reaches Lending (sibling Spring contexts), and new lending copies get a random branch | `LibraryApplication.java:16-20`, `lending/book/application/CreateAvailableBookOnInstanceAddedEventHandler.java:24-27` | Likely |
| F7 | A rejected hold or cancel returns **500** in practice (because of F1); if F1 were fixed it would return 200/204. The checkouts collection's self link points to holds | `lending/patronprofile/web/PatronProfileController.java:89, 112, 120` | Confirmed by reading |
| F8 | No command produces `BookReturned`, and checkout has no HTTP route | — | Confirmed |
| F9 | Three of the six hexagonal ArchUnit rules target a `ui` package that does not exist (the web package is `web`), so they check nothing | `lending/architecture/LendingHexagonalArchitectureTest.java:34-67` (test tree) | Confirmed |
| F10 | Only Book is versioned, and `AggregateRootIsStale` is never handled or retried | `lending/book/infrastructure/BookDatabaseRepository.java:51-91` | Confirmed |
| F11 | `MaximumNumberOhHoldsReached` typo; it is also emitted for researchers; the README says "more than two" overdue checkouts (the code rejects at two) and "title and price" (no price exists) | `lending/patron/model/PatronEvent.java:92`, original `README.md:41, 53` | Confirmed |
| F12 | Commands carry `timestamp` and `libraryId` that the services ignore; durations use `Instant.now()` | `lending/patron/application/hold/PlaceOnHoldCommand.java:29-34` | Confirmed |
| F13 | A whitespace-only title or author is accepted: `isEmpty()` runs before `trim()` | `catalogue/Book.java:33, 47` | Confirmed |
| F14 | An ISBN ending in `\|` is accepted: inside the character class of `^\d{9}[\d\|X]$` the `\|` is a literal pipe, not an alternative | The ISBN pattern quoted in S1 | Confirmed by reading the pattern; the port rejects it (found in the J06 review, round 3; approved by the owner with the J06 merge, #28) |

A straight port would copy these into a new codebase with green tests. In the port, the enforced
event contract would catch F4 at start-up (G3), and the final-state assertions of the flow tests
would catch F2 and F6 (G5).
