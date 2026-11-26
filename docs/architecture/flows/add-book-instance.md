---
title: "Flow: Adding a book instance makes a copy available"
status: reviewed 2026-11-26
pilot: yes
---

# Adding a book instance makes a copy available

```mermaid
sequenceDiagram
  %% contract: flow
  %% test: test/flows/add-book-instance.test.ts
  actor Librarian
  participant catalogue
  participant book
  Librarian->>catalogue: AddBookInstance
  catalogue-->>book: BookInstanceAddedToCatalogue
```

**Final state:** `books` has the copy as available at the branch given in `AddBookInstance`.
In the original the event probably never reaches Lending, and the branch is random (F6).
