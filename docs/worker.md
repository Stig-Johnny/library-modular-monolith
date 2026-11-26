---
title: The AI worker
status: reviewed 2026-11-26
---

# The AI worker

## Boundary

- **DeepSeek** (`deepseek-flash`) runs as an OpenCode agent inside an isolated Linux VM: no internet,
  no credentials, no push rights, no shared folders. Its only way out is a capped, metered gateway on
  the host, which holds the key.
- Each job is bounded: a `plan` step (5 model steps) reviewed by Claude, then a `build` step (15
  steps), then the patch is exported and reviewed again.
- **Generated code runs only in the VM and in CI**, never on the host. The host applies a reviewed
  patch.
- **Protected paths:** a patch touching `docs/architecture/**`, `tools/verify/**` or a ported test's
  expected values needs the owner's approval (ADR 0005).

## Data boundary

The worker sees only this repo: a port of public MIT code plus our design. No customer data,
secrets, credentials or private infrastructure, ever. DeepSeek's hosted API stores data in China
and trains on it by default, which is acceptable for this content only. Anything with personal or
customer data would go to a provider with an EU data processing agreement and no training, or to a
self-hosted model.

## What each job records

Every accepted change records, in a "Worker record" paragraph of its squash commit (the commit's only
trailer is the co-author line):

```text
Worker record: implemented by deepseek-flash (OpenCode 2.2.6, job J03); reviewed by claude-opus-5-5;
worker requests 14; worker cost USD 0.031; review minutes 12; gate catches G1×2; review catches 1.
```

The same numbers go into the job ledger below, which is what P2 measures.

## Jobs

| Job | Scope | Phase |
|---|---|---|
| J01 | Re-derive the Java import graph and event flow as Mermaid, without seeing ours | P1 |
| J02 | Contract-block parser (grammar v1) and its fixtures | P2 |
| J03 | G1 and G2 with fixtures | P2 |
| J04 | G3, G4 with fixtures; the per-component SQL capability | P2 |
| J05 | Commons: bus, outbox, dispatcher, receipts | P2 |
| J06 | Pilot slice: catalogue add-instance, patron place-on-hold, book state and duplicate detection, compensation | P2 |
| J07 | G5 recorder and the three pilot flow tests; crash and concurrency tests | P2 |
| J08–J13 | P3 to P6 | later |

## Job ledger

Updated by hand after each job. Cost is what the gateway accounted for the job's model requests.

| Job | PR | Worker requests | Worker cost (USD) | Steps used | Review catches | Gate catches |
|---|---|---|---|---|---|---|
| J02 plan | #11 | 4 | 0.015 | 4 of 5 | 8 open questions answered as rulings R1–R9 | — (no gates yet) |
| J02 build | #11 | 15 | 0.115 | 15 of 15 (stopped before its green run) | 5 error paths without a fixture; a capitalised marker skipped silently | — (no gates yet) |
| J02 fix | #11 | 19 (two rounds: 15 + 4) | 0.180 | 15 of 15, then 4 of 15 | Code review (S1–S6): flowchart named `flow`, nested fences, count-only tests, no line numbers per edge, no exported lookup | — (no gates yet); its own fixture table turned red when round 1 skipped the tests |

**J02 totals:** 38 worker requests, USD 0.31; 2 accepted worker patches (build, fix) plus 1 reviewer commit (5 fixtures, 1 fix). Follow-ups: #9 (type-checking for G7), #10 (G5 comparison rule).
