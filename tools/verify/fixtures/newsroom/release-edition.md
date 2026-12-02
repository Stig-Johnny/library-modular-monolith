---
pilot: yes
---

```mermaid
sequenceDiagram
  %% contract: flow
  %% test: release-edition
  actor Editor
  participant proof
  participant story
  participant feed
  Editor->>proof: POST /edition
  proof->>story: ReleaseEdition
  story-->>feed: EditionReleased
```
