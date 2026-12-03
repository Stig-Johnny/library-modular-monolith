---
title: Review findings
status: updated by hand, 2026-11-29 (one file per job or prep step; J02-J04 backfilled from the review reports)
---

# Review findings

One file per worker job: every finding a review raised, the commit it was raised against, and
what happened to it (fixed by the worker, fixed by the lead, accepted with a reason, or moved to an
issue). This is the evidence behind "review catches" in the [job ledger](../experiments/worker.md#job-ledger)
(plan, D13).

| Job | What | PR | File |
|---|---|---|---|
| J02 | Contract-block parser | #11 | [J02](J02.md) |
| J03 | Gates G1 and G2 | #14 | [J03](J03.md) |
| J04 | Gates G3 and G4, static parts | #18 | [J04](J04.md) |
| J05 | Commons: bus, outbox, dispatcher | #23 | [J05](J05.md) |
| J06 | Pilot slice on SQLite | #28 | [J06](J06.md) |
| P9/P10 prep | .NET and Java check stages in the worker VM (sandbox, six fresh security reviews) | #49 | [P9P10-sandbox](P9P10-sandbox.md) |
| P9 prep | Protected .NET build files and the build-file gate (two fresh security reviews) | #51 | [P9-build-files](P9-build-files.md) |
| P9-2 | The C# SQL capability and SQLite adapters, the C# placement rules (a design review and four fresh security rounds) | #75 | [P9-2](P9-2.md) |

The low-severity findings that were moved to follow-ups (from #127 on) are listed, with their state, in
[follow-ups](follow-ups.md).
