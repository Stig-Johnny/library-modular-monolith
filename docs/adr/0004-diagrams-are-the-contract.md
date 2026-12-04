---
title: "ADR 0004: Diagrams are the contract"
status: accepted (Claude as owner, 2026-11-26; owner may overrule)
date: 2026-11-26
---

# ADR 0004: Diagrams are the contract

## Context

Architecture diagrams usually go stale, because nothing connects them to the code.

## Decision

- Diagrams are **Mermaid** blocks in Markdown files under `docs/architecture/`. GitHub renders them;
  the gates parse the same block (grammar v1 in [Verification](../verification/README.md)).
- Each enforceable diagram has one gate (G1–G5); the mapping is in [Verification](../verification/README.md).
- The C4 context presents the people who use the system. The container diagram names the shipped apps and their entry files. V-11 checks its app boxes against the committed tree under `apps/` and the configured composition roots.
- **Changing the architecture means changing the diagram first**, in the same pull request. The
  diff of the diagram is the architecture review.
- **Ownership at scale:** each module's contract file is owned by that module's team (CODEOWNERS);
  the platform team owns the gates. An architecture change needs both.

## Consequences

Diagrams outside the code gates carry an `illustrative` comment with an owner and review dates.
The [verification guide](../verification/README.md#diagram-markers) defines the marker and how
overdue reviews are reported.

- A stale diagram fails CI.
- We support a small Mermaid subset (flowchart edges, sequence messages, class tags). The parser
  rejects anything else rather than guessing.
