---
title: Decisions log
status: living document
---

# Decisions log

On 2026-11-26 the owner asked Claude to run independent reviews and to decide **acting as the
owner**. Claude takes review, design and fix-or-keep decisions; **spending, credentials,
infrastructure changes and approving third-party code stay with the owner**. Every row can be
overruled.

| # | Decision | Decided | By |
|---|---|---|---|
| D1 | Repo home | **`Stig-Johnny/library-modular-monolith`**, created through OpenTofu. It starts **private** and becomes **public** only after a pre-publication check: full-history secret scan, noreply commit emails, no links to private resources | **Owner**, 2026-11-26 |
| D2 | May the worker see this repo's code? | **Yes.** It is a port of public MIT code plus our design; no customer data or secrets (see [worker](worker.md)) | Claude as owner |
| D3 | Raise the worker's caps | **1,000 requests / USD 25** (the gateway's code maximum after raising its hard ceiling from 450 requests). Recorded in the sandbox's budget policy with the ledger hash, and the restart verified | **Owner**, 2026-11-26 ("I think it is ok to spend more") |
| D4 | `typescript` | **Approved: 6.0.3**, with the conditions in [security/typescript-review.md](security/typescript-review.md) (exact pin, lockfile, `npm ci --ignore-scripts`, never `npx tsc`, `NODE_DISABLE_COMPILE_CACHE=1`, no plugins or tsserver, re-review on any version change) | **Owner**, 2026-11-26 |
| D5 | Findings F1–F13 | **Fix all thirteen**, each with a test for the intended behaviour | Claude as owner |
| D6 | Pilot scope | Add copy → place hold → duplicate → compensation; G1–G5 and G7; G6 in P3 (Codex's minimum) | Claude as owner |
| D7 | PostgreSQL | **Yes, in P7**; the `pg` security review runs **after the pilot** | **Owner**, 2026-11-26 |
| D8 | Duplicate compensation | New `CancelDuplicateHold` command on the patron side, not the normal cancel path (which, after F2's fix, would refuse) | Claude as owner |
| D9 | Delivery semantics | FIFO per module outbox; receipts per `(eventId, handlerId)`; retries then dead letter; held stream per publishing aggregate | Claude as owner |
| D10 | Flow comparison | Order across deliveries is the contract (deterministic dispatch); handlers of one publication compared as a set; plus final state | Claude as owner |
| D11 | Worker profile (P0) | **Done 2026-11-26.** A second, separately sealed VM for this repo, sharing the gateway, its ledger and the one-job-at-a-time lock; Node v24.22.3 LTS (checksum file signed by a Node release key). Hardened after an independent review: repository code runs as a separate account. Boundary in [worker](worker.md) | **Owner**, 2026-11-26 |
| D12 | Back-to-back publications of one event (G5) | A set of same-sender, same-event lines ends where a receiver repeats; the repeat starts the next publication. No diagram change ([#10](https://github.com/Stig-Johnny/library-modular-monolith/issues/10)) | **Owner**, 2026-11-26 |
| D13 | Evidence features | Generated "actual" module and event diagrams diffed against the contracts (the G5 recorder is the observed view); a review-findings file per job; owner, rationale and expiry on every gate exception; a reuse plan in every plan job; capability IDs for S1–S26 with generated coverage (P2). See [plan](00-plan.md#evidence-features-d13) ([#16](https://github.com/Stig-Johnny/library-modular-monolith/issues/16)) | **Owner**, 2026-11-26 |
| D14 | More than one language under the same diagrams | **Yes: a C#/.NET port of the pilot slice first, then an extractor that reads the original Java.** The Mermaid contracts stay the single source; each language gets a small extractor that produces the same neutral "actual" model, and one comparer reports "design vs code" per language. The .NET SDK goes through the same third-party review as `typescript` (D4) before it enters the worker VM | **Owner**, 2026-11-27 |
| D15 | Order and budget for the multi-language plan | **J06 (TypeScript slice), then P9 (.NET port of the same slice and a C# extractor), then CI and going public, then P10 (Java extractor over the original) and J07.** The owner: "It is important that it shows how the same diagrams can be tested against code in multiple languages", so the repo goes public with two languages checked by one set of contracts. Worker caps raised to **2,500 requests / USD 50** (from 1,000 / USD 25; 757 requests and USD 12.63 used at the change) | **Owner**, 2026-11-27 |
| D16 | Code quality bar | The owner: "It is important that we generate quality code and don't generate what many people call AI slop". A written standard ([code standards](code-standards.md)) checked in every fresh review; type checking (G7, `tsc --strict` with hand-written Node declarations, #9) wired in next; the clone gate G6 brought forward from P3 into P2; a quality pass on code already merged | **Owner**, 2026-11-27 |
| D17 | Engineering approach page | **One page maps each principle to what holds the code to it** (gate, review or nothing yet) and lists what is not built; principles only, no outside documents named. See [engineering approach](engineering-approach.md) ([#25](https://github.com/Stig-Johnny/library-modular-monolith/issues/25)) | **Owner**, 2026-11-27 |
| D18 | When the repo goes public (changes D15's order) | **J06, then CI and going public (pre-publication check, OpenTofu, GitHub Pages), then P9 (.NET), P10 (Java) and J07.** J06 is one complete slice under all the gates; the second and third languages then land in public. Not before J06: the slice would be half-built and the gates would run without CI | **Owner**, 2026-11-27 ("After J06, then P9 (Recommended)") |
| D19 | Quality by rules, not by the lead's fixes | **Anti-slop gates and tests-first before J06-D**: stricter `tsc` flags, the clone gate G6, rules for unused exports, unchecked `as` and assertions inside `if` in tests, a generated inventory of what exists and a fixed checklist in every brief, scenario tests written by the lead before the worker builds. Findings are traced to the rule, brief or gate that should have caught them, and first-pass quality is measured per job. Lines the lead writes are counted separately, so tests-first does not flatter the worker. A linter is decided only after security reviews of the candidates. The owner: "Remember. This is also a test to see if we can get the instructions and rules so good that even DeepSeek can create quality code that we can be proud of" | **Owner**, 2026-11-27 ("Gates + tests-first now (Recommended)") |
| D20 | Linter | **Biome 2.6.9, adopted on or after 2026-12-01** under the conditions of its security review; ESLint with typescript-eslint was reviewed too (95 new packages, 12 from a maintainer compromised in August 2026, and its config is executed code) and not chosen. ADR 0002 amended. Both reviews are in [security](security/) | **Owner**, 2026-11-27 ("Biome from Dec 1 (Recommended)"; earlier: "You would need to do a security review on all of these before we descide") |
| D21 | Live view | **Server-Sent Events plus one shared JSON event-log format** (the G5 recorder's), streamed by each backend: Node with `node:http`, .NET 10 with `TypedResults.ServerSentEvents`, Java with Spring's `SseEmitter` if a Java backend is ever added; **one static viewer page** that works for any backend and replays recorded runs on GitHub Pages. No WebSocket package. Part of P8, after J07 and going public; the module and layer diagrams change first | **Owner**, 2026-11-27 ("Yes, P8, SSE + shared format (Recommended)"; asked: "Dow e have something that will work for both dotnet, java or node backend?") |
| D22 | Licence of the new work | **MIT** (`LICENSE`), like the original (`LICENSE-original`); `package.json` already said MIT | **Owner**, 2026-11-28 ("MIT (Recommended)") |
| D23 | Three ports under one set of diagrams | **Node (built), .NET (P9) and Java (P10) each get a port of the pilot slice built by the worker under the same Mermaid contracts and gates**, each with its own extractor feeding one comparer. Changes D14, where Java was only an extractor over the original; that comparison stays as a reference. Each new toolchain (.NET SDK, JDK and build tool) goes through the same security review as `typescript` first | **Owner**, 2026-11-28 ("we have to show that we can produce quality code in both dotnet, java and node using the same diagrams") |
| D24 | Toolchains for the .NET and Java ports | **.NET SDK 10.0.404 and Temurin JDK 25.0.5.1+2 with no build tool**, each from hash-pinned official archives through a hash-checked download step, only in the worker VM and CI, under its review's conditions (ADR 0002 amended). The reviewer found the JDK and Gradle versions approved earlier for another project now have published vulnerabilities, so neither is reused | **Owner**, 2026-11-28 ("Approve both (Recommended)") |
| D25 | Test frameworks for the .NET and Java ports | **MSTest 4.x for .NET** (only MSTest.TestFramework and MSTest.TestAdapter, on Microsoft.Testing.Platform, telemetry opted out) and **JUnit Jupiter 6.1.3 for Java** (the single signed console-standalone jar, JUnit's own assertions, no AssertJ), each after its own security review. Chosen after a sourced comparison of MSTest, xUnit, NUnit, TUnit, JUnit, TestNG and in-repo harnesses: the idiomatic choices, with clean or minor advisory histories | **Owner**, 2026-11-28 ("Do research on this", then "MSTest + JUnit standalone (Recommended)") |
| D26 | Database access for the .NET and Java ports | **SQLite in all three ports**, through Microsoft.Data.Sqlite (with SQLitePCLRaw) for .NET and xerial sqlite-jdbc for Java, each after its own security review: the same engine keeps the data contract, the SQL rules and the runtime SQL guard identical across languages | **Owner**, 2026-11-28 ("SQLite via mainstream drivers (Recommended)") |

## Review round, 2026-11-26

Four independent reviewers read the drafts: an engineering-leader reviewer, a fact checker against
the Java source, a brevity reviewer, and Codex (twice). What changed as a result:

- **Corrected facts:** a rejected hold returns 500 in the original, not 200 (F7); the three
  failure events are never published (F1); the claim that Spock helper calls assert nothing was
  wrong and is dropped (F9 keeps the `ui` rules); a new finding, F13 (whitespace-only titles).
- **Contract gaps closed:** missing `patron --> catalogue` and `--> commons` edges, the module
  composition root, the `FindCheckedOutBook` port, initiating commands in the duplicate flow,
  `PatronCreated`.
- **Design fixes:** dedicated compensation command (D8); exact delivery and receipt rules (D9);
  flow comparison rules (D10); the race test split into a deterministic duplicate test and a real
  version-conflict test between two dispatchers; G4 enforced at runtime per owner, not only by
  scanning; a contract grammar; ADR 0006 for what gates cannot catch.
- **Tone:** future tense for everything not built; no audience-specific wording in the repo; one
  place for each repeated point; reading path cut to about 10 minutes.
