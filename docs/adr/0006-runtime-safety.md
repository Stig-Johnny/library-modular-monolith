---
title: "ADR 0006: What the gates cannot catch"
status: accepted (Claude as owner, 2026-11-26; owner may overrule)
date: 2026-11-26
---

# ADR 0006: What the gates cannot catch

## Context

Gates stop known classes of mistakes before merge. Code that passes every gate can still misbehave
in production. The runtime layer has to make that visible, contained and reversible.

## Decision

| Concern | Mechanism |
|---|---|
| **Observability** | Structured JSON logs with `correlationId` and `causationId`; the G5 recorder doubles as a tracer and emits OpenTelemetry-compatible spans; metrics: outbox depth and lag (p95), handler duration, retries, dead letters, held streams, rejections by policy reason |
| **Failure containment** | Retries with backoff (5 attempts), then dead letter; later events of the same publishing aggregate are held, never skipped silently; operator commands to replay or skip, with an audit entry |
| **Event evolution** | Each event carries `type` and `schemaVersion`. Inside a module, readers of supported versions tolerate extra fields and validate those they consume. At a trust boundary the adapter rejects unknown input fields. Upcasters read old versions. Breaking changes follow expand → migrate → contract. |
| **Progressive delivery** | Feature flags read at the use-case boundary; new behaviour (first: `lending.returnBook`) ships dark and is turned on per environment |
| **Schema changes** | Migrations are additive first (expand/contract), so the previous release can still run against the new schema; that is the rollback path |
| **Health** | Liveness (process up) and readiness (databases reachable, outbox lag under a threshold), so an orchestrator can route around a stuck instance |

## Consequences

- The pilot (P2) has the outbox and receipts; the rest of this table arrives in P3, before the full
  port, so later jobs are built on it. Schema changes are the exception: plan step M1 builds them,
  before P7, because until then every database starts empty (D47).
- These signals are what the "review minutes" metric cannot see: they measure whether accepted code
  behaves.
