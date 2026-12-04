---
title: Broken diagrams
status: deliberately broken
---

```mermaid
bogusDiagram
```

```mermaid
flowchart LR
%% illustrative: owner=lead; checked_on=2026-01-01
```

```mermaid
flowchart LR
%% illustrative: owner=patron; checked_on=2026-01-01; review_by=2026-01-02
```

```mermaid
flowchart LR
%% illustrative: owner=lead; checked_on=2026-02-29; review_by=2026-03-01
```

```mermaid
flowchart LR
%% illustrative: owner=lead; checked_on=2026-02-28; review_by=2026-02-30
```

```mermaid
flowchart LR
%% illustrative: owner=lead; checked_on=2026-03-02; review_by=2026-03-01
```

```mermaid
flowchart LR
%% illustrative: owner=lead; checked_on=2026-03-02; review_by=2026-06-01
```

```mermaid
flowchart LR
%% contract: example
%% illustrative: owner=lead; checked_on=2026-12-01; review_by=2027-03-01
A --> B
```

```mermaid
flowchart LR
A --> B
%% contract: ignored
```

```mermaid
flowchart LR
%% contract: malformed
A -- invalid edge --> B
```

```mermaid
flowchart LR
%% illustrative: owner=lead; checked_on=2026-12-01; review_by=2027-03-01
%% illustrative: owner=lead; checked_on=2026-12-01; review_by=2027-03-01
