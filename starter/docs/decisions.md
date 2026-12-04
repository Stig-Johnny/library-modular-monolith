---
title: Decisions
status: current
---

# Decisions

Give each decision a unique ID such as `D1` in the first column. Use D-IDs or four-digit ADR
numbers in supersession markers. Append markers to the **Decision and reason** cell as shown below.

- `<br>**Supersedes D1, 0001**` lists the decisions this one changes.
- `<br>**Superseded by D2**` marks the old decision, or use
  `<br>**Superseded in part by D2 (scope)**` for a partial change.

Update both records together. For ADRs, use the [front matter keys](adr/template.md).

| ID | Decision and reason | Date | Decider | Decider's own words | Evidence |
|---|---|---|---|---|---|
| <D-ID> | <what changed and why> | <date> | <person> | <verbatim approval, or "not recorded"> | <ADR, issue or review link> |
