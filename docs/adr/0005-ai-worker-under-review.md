---
title: "ADR 0005: AI worker under review"
status: accepted (Claude as owner, 2026-11-26; owner may overrule)
date: 2026-11-26
---

# ADR 0005: AI worker under review

## Decision

- **DeepSeek** (`deepseek-flash`, via OpenCode in an isolated Linux VM) implements bounded jobs.
  It has no internet access, no credentials and no push rights. Its only way out is a capped,
  metered gateway on the host.
- **Claude** plans each job and reviews the plan and the patch. The patch is built and tested inside
  the VM, then in CI on a runner without secrets; generated code never runs on the Mac.
- **The owner** approves any change to diagrams, gates or a ported test's expected outcome, and
  merges. Claude recommends; the owner decides.
- Each commit records its origin and review effort in trailers ([worker](../worker.md)).
- **Data boundary:** the worker sees only this repo (public MIT port plus our design). Never customer
  data, secrets or private infrastructure. The model is chosen by data class: personal data would go
  only to a provider with an EU data processing agreement and no training, or a self-hosted model.
- **Protected paths:** a patch touching `docs/architecture/**`, `tools/verify/**` or a ported test's
  expected values needs the owner's approval.

## Consequences

- Verification is the bottleneck, by design. The gates in ADR 0004 are meant to make cheap code
  generation safer to accept; the P2 pilot measures whether they do (review minutes per change,
  defects found by gates versus review, false alarms).
- The provenance table in the README shows cost, review effort and review outcome per job.
