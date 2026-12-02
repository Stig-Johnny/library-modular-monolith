```mermaid
flowchart LR
  %% contract: desks
  boot --> feed
  boot --> press
  boot --> platform
  press --> feed
```

```mermaid
flowchart LR
  %% contract: workgroups
  desk --> story
  desk --> proof
  story --> feed
```

```mermaid
flowchart LR
  %% contract: tiers
  storage --> rules
  screen --> rules
```

```mermaid
flowchart LR
  %% contract: bulletins
  feed --> PaperLoaded{{PaperLoaded}}
  PaperLoaded --> story
```

```mermaid
flowchart LR
  %% contract: records
  feed --> articles
  story --> impressions
  proof --> corrections
```
