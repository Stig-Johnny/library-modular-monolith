---
title: Plan
status: reviewed 2026-11-26 (four independent reviews merged); decisions in decisions-log.md
---

# Plan

## Goal

Show, on a small but complete domain, how a modular monolith stays honest when AI writes much of
the code: contracts as diagrams, gates that are proven able to fail, event plumbing that survives
crashes and races, and runtime signals for what gates cannot catch.

It is also an experiment (D19): can the instructions, rules and gates be made good enough that a
low-cost model writes code we are proud of? So a finding in a worker patch is not quietly fixed by
the lead: it is traced to the rule, brief or gate that should have prevented it, that is
improved, and first-pass quality is measured per job ([worker](worker.md#first-pass-quality)).

## Honesty rules

- The domain, rules and test scenarios are the original authors'. The README credits them; the MIT
  notice is kept.
- The repo states which parts DeepSeek wrote, which Claude wrote, and what was reviewed.
- Nothing is described in the present tense until a test or a gate shows it.

## Duplicate detection, both meanings

| Kind | What |
|---|---|
| Domain | Two patrons hold the same copy. The Book aggregate detects it (`BookDuplicateHoldFound`) and the patron side compensates. |
| Code | A clone gate (G6) fails CI on copy-pasted code above a token threshold. |

## Phases

Order (D18): the J06 pilot slice, then CI and going public, then P9 and P10 (the same diagrams
over .NET and Java), then J07. The other phases follow. Changed by D54: after the demo, M1, P7 and
P3's runtime layer come before P10, and P10 reads the original Java only.

| # | Phase | Done when |
|---|---|---|
| P0 | Setup: worker profile for this repo, Node 24 in the worker VM, `typescript` review decided | **Done 2026-11-26**: VM verified (41 of 41 checks then; 44 of 44 today, see [worker](worker.md#boundary); hostile probe refused); `typescript` 6.0.3 approved |
| P1 | Diagrams (drafted and reviewed 2026-11-26). DeepSeek re-derives the Java import graph and event flow independently (J01); differences are resolved | Owner approves contracts, scenarios S1–S26 and findings F1–F13 |
| **P2** | **Pilot slice** (below) | Gates reject their fixtures; slice green; metrics recorded; owner decides to continue |
| P3 | Gate G6 (clones); `catalogue` complete; ADR 0006 runtime layer: metrics, retries, dead letters, replay command | Gates green; crash tests green |
| P4 | `lending.patron`: all policies and use cases, policy mutation smoke test | Ported patron specs green; all mutants killed |
| P5 | Cancel, checkout, return (behind the `lending.returnBook` flag), expiry and overdue (daily scheduler) | Flows green |
| P6 | Read models: daily sheet, patron profile HTTP API | Endpoint tests green |
| M1 | Schema migrations and rollback (D47, ADR 0006), before P7 and before any data survives a deploy: numbered migration files per module, applied by that module's factory and recorded in the module's own database; G4 checks the migration SQL against [data.md](architecture/data.md); migrations are additive first (expand/contract), so the rollback is to run the previous release | A CI test runs the previous release's tests against the new schema and passes; a migration that drops or renames a column a release still reads fails the gate |
| P7 | PostgreSQL adapter: one schema and one role per module, two app instances in the race test (if the `pg` review is approved) | Same tests green on PostgreSQL |
| P8 | Walkthrough script, "break the architecture" demo, provenance and review-effort table; a live view (D21): each backend streams the G5 event log over Server-Sent Events in one shared JSON format, and one static viewer shows it live or replays a recorded run | Owner dry run; the same viewer shows a TypeScript and a C# run |
| P9 | Same diagrams, second language (D14): C#/.NET port of the pilot slice; a C# extractor feeding the same comparer; the .NET SDK, MSTest and Microsoft.Data.Sqlite reviewed and approved (D24, D27), installed in the worker VM with the lead's pinned build files (#51); built and tested in CI by the required `dotnet` job (#57, infra#906) | "design vs code" reported for TypeScript and C# from one set of contracts; the .NET pilot tests green |
| P10 | Same diagrams, third language (D14, narrowed by D54): a Java extractor feeding the same comparer, run read only on the original `ddd-by-examples/library`, on the JDK's own compiler API (D24); no Java port, so JUnit and sqlite-jdbc (D27) stay approved but unused | "design vs code" reported for TypeScript and C#, and for the original Java next to them, from one set of contracts |

## AI discoverability (D51)

Asked by the owner on 2026-11-30, from an external review: an AI agent with no clone, terminal or
memory must be able to find and review any part of the code from direct links.

| Step | Who | What | Done when |
|---|---|---|---|
| A-1 | lead | The README names both implementations, where each lives and its entry points; a root `AGENTS.md` gives the layout, the rules, the conventions and the commands | Both on `main`. **Done** (#118) |
| A-2 | lead | A generated repository map (`docs/repo-map.md`): each project and module, its files with links, their public symbols, the contracts each implements, the scenarios and the tests that pin them; and `llms.txt` at the root pointing to it. Generated by `tools/verify` from the parsers the gates already use (no new package); CI regenerates it and fails when the committed copy differs; it is stamped with the sha256 of its inputs and the generator's version (V-3), not its own commit | CI fails a pull request that changes a public symbol without the map |

## Lighter, reusable verification (D52)

From an external review passed on by the owner on 2026-11-30. Order ruled by the owner: J07-4 first,
then V-1 to V-5, then V-6 and V-7; V-8 waits for its sizing; V-9 goes with the demo. V-10 to V-12
come from a peer review (D54) and follow V-7.

| Step | Who | What | Done when |
|---|---|---|---|
| V-1 | lead | Tag every rule in `code-standards.md` and in the gates as `design` (good design for any team) or `worker` (a guard rail for the DeepSeek worker, D19), each `worker` rule with the finding that motivated it | A switch turns the `worker` set off without touching the `design` set; both sets' counts in the README. **Done** (#135: 59 design, 3 worker; `all.ts --without worker`) |
| V-2 | lead | A verification budget: gate lines against app lines, and the gates' runtime, one line per phase in this plan; every new rule names what it catches and its finding. A `worker` rule that has not fired in N jobs is a candidate to drop; `design` and security rules are not dropped for being silent | The budget line is in this plan for P2, P9 and J07. **Done** (#133, below) |
| V-3 | lead | Every generated file (rendered actuals, the A-2 map) names its commit and the generator's version; rendered actuals already carry the commit (`tools/verify/extract.ts`) | A test fails a generated file without both. **Done** (#136, `tools/verify/generated.ts`). A file that is itself committed cannot name the commit that holds it, so A-2's map names the sha256 of its inputs and the generator's version, and CI's regenerate-and-compare stays exact |
| V-4 | lead | A worker summary per phase from the ledger: accepted changes, rework rounds, lead lines against worker lines, cost per accepted change, against a baseline | The summary for J07 is in the README's evidence section. **Done** (#133, [worker page](worker.md#summary-per-phase)) |
| V-5 | lead | Gitleaks (8.30.1, reviewed and sha256-pinned) on every pull request and push to `main` in CI, and one README line on main's protection (required `check` and `dotnet`, a review, no force-push) | A CI job fails on a planted fake secret (negative control). **Done** (#134: gitleaks 8.30.1 in `check`; controls A to F2 on the identical script; the first push run on `main` scanned its commit) |
| V-6 | lead, then worker | G1-G4's TypeScript side on the TypeScript compiler API (`typescript` 6.0.3, already approved and run as `tsc`) instead of the hand-written import parser; the text scanners stay as defence in depth (D37) | The same actual model and gate results on the real tree and every fixture; `imports.ts` mostly gone. **Done** (#141, #142, #143, #145, #146 and step 5: the gates read through the parser; `imports.ts` 1,059 to 266 lines, the scanner 1,059 to 935 in all; equivalence held on every file and gate before the hand lexer was retired) |
| V-7 | lead | Split `tools/verify` into an engine (contract grammar, extractors, comparer, gates) and a per-repo config (layout, modules, allowed built-ins), inside this repository; no published package until a second repository needs it | Production reads the reviewed policy. Step 6 retires the original readers (#167). [Migration evidence](verification/v7-baseline.md). |
| V-8 | lead | Size the C# extractor on Roslyn (the reviewed SDK ships `Microsoft.CodeAnalysis.CSharp.dll`), which needs a C# tool built before the gates under the build-file rules (D30); planned only after the sizing | A sizing note with the cost and the build-order change |
| V-9 | lead | The observed-runtime view: the deployed demo's recorded flows compared with the diagrams, and the README names the version observed (with D-3/D-4) | The demo's flows compared, version named |
| V-10 | lead | Check which production file may request each publisher in Node and C#. | Both gates reject a file that requests another component’s publisher (#171). |
| V-11 | lead | Check the C4 container diagram against the shipped apps and their entry files. | Missing apps, extra boxes and missing entry files fail verification (#173). |
| V-12 | lead | Shorter pages behind the 10-minute path: `verification/README.md` (624 lines) and `worker.md` (242) cut to what a reader needs, the rest linked | Each page at most half its length, with cited sections preserved. Guides shortened in [#169](https://github.com/Stig-Johnny/library-modular-monolith/issues/169). |

### Verification budget (V-2)

Updated by hand, 2026-11-30, by the lead, from the commits named (line counts of `tools/verify/*.ts`
against `src` and tests; runtime from the VM's `repo-tool check all` at 72625bb). The budget asks
whether the gates stay smaller than what they check, and cheap to run.

| Phase end | Commit | Gate code | Gate tests | App code | App tests | Gate code / app code |
|---|---|---|---|---|---|---|
| P2 (J06, Node only) | 8c7f02f | 3,615 | 2,202 | 3,742 | 4,292 | 0.97 |
| P9 (C# port, gates for both) | 8bebc4b | 5,524 | 3,554 | 8,403 | 10,377 | 0.66 |
| J07 (to J07-4) | 58c3ac3 | 6,268 | 4,192 | 9,119 | 10,890 | 0.69 |
| V-1 to V-6 (the parser) | 21246cb | 6,479 | 4,743 | 9,119 | 10,890 | 0.71 |
| V-7 (retirement) | 0f95c58 | 7,103 | 6,640 | 9,119 | 10,890 | 0.78 |

V-6 did not shrink the gates much: the scanner went from 1,059 lines (`imports.ts`) to 935 (`imports.ts` 266,
`source.ts` 538, `scanned.ts` 131), not the 400 fewer the design estimated, and V-1, V-3, V-5 and the lockfile
check added rules, so gate code grew by 211 lines since J07. Its gain is correctness: a real parser decides what
the code says, which closed a hole the hand lexer had (an import behind a spread, #144) and, before the switch,
one the first tree reader had (a decorated import declaration), and the test stage went from 6.0 s to 9 to 12 s.

Runtime is still not the cost: at J07 the gates' own stage took 0.5 s, the type check 0.8 s and the flow
compare 0.1 s, the Node tests with the gates' tests 6.0 s, and the .NET build 7.2 s; after V-6 (VM check at
f2feaaf) the gates took 1.1 s, the type check 1.7 s and the tests 12.0 s (9.3 s in another run), since every
gate now parses each file. The cost is lines to read and keep: every new rule names what it catches and its finding (V-1's
register).

**V-7 maintenance cost.** The worker counted newline-delimited lines recursively at `0f95c58`. The table counts production and test TypeScript separately. Outside those columns are 180 lines of ambient declarations, 916 lines of configuration and other verifier data, and 1,118 lines in 204 fixture files. Before V-7 those three counts were 153, 119 and 833. At the Step 5 merge, 62 migration files alone added 9,889 lines. Step 6 removes them. In one full VM run at the measured revision, verification took 1.6 s, strict types 1.7 s, Node tests 22.3 s, the .NET build 8.5 s and flow comparison 0.1 s.

The lasting cost is concentrated in verification. The apps gained no lines during V-7. The verifier went from 23 to 59 production files and gained 624 lines. A maintainer tracing a G3 event finding now crosses the public gate, repository binding and configured event reader. Keep the public commands and app-test readers stable. For the next gate change, start with the failure it must catch and reuse the existing reader. A second repository with a concrete requirement would justify revisiting packaging.

The contributor documentation also repeats itself. At Step 5 the verification guide was 630 lines and mixed gate behavior with bus, outbox, SQLite and concurrency design. Nine historical security reviews accounted for 4,593 of the 8,169 Markdown lines in the root guides and `docs/`. Keep those reviews available as evidence. For the next documentation edit, let the verification guide own failure messages and commands, link application behavior to its architecture document, and keep project status in the plan. This step shortened the verifier introduction, retired the migration diary to a permanent link, and removed the repeated work queue from the agent guide.

## The demo on Cloudflare (D41-D48)

Asked by the owner on 2026-11-30. Each step lands as its own reviewed PR, diagram first.

| Step | Who | What | Done when |
|---|---|---|---|
| J07-1 | lead | The G5 comparer `tools/verify/flows.ts` and its tests: one log format (D21), the comparison rules (D10, D12), the `full` and `from-use-case` modes (D41), the command line (D45); flow diagrams name their flow (`%% test: <flow-name>`). **Done** (#103) | The comparer proven able to fail by `flows.test.ts` |
| J07-2 | lead | Node's recorder and flow logs (lead work: the recorder is the evidence, so no test may write it; D46 lets only `main.ts` write the file): the add-book-instance and duplicate-hold flow tests write `<logs>/node/<flow-name>.jsonl`. **Built** (#105): both record and compare inline (D45); the step is done when its "Done when" holds, after place-on-hold's log (J07-3, its diagram starts with the HTTP request) and one log directory for `flows.ts` (J07-5) | The Node logs pass `flows.ts --app node=full` |
| J07-3 | lead, then worker | Node's patron-profile HTTP endpoint (`node:http`), recorded from the request on. **Built** (#111): the lead's tests first, the route and its server by the DeepSeek worker | place-on-hold's Node log starts at `POST /profiles/{patronId}/holds` |
| J07-5 | lead | Runner r9 and the CI step (D45), **before J07-4** so the C# recorder is compared the moment it lands. The flow tests write to one shared directory, `<os temp dir>/library-flow-logs/<app>/<flow>.jsonl`, through each app's composition root (no test writes a file, G8 rule 5); every other test keeps a private directory. The runner keeps that directory across stages, empties it when a check starts, and ends with a `flows` stage: `flows.ts --logs <dir>` with each app the check ran. In CI the Node job and the .NET job each compare their own app. **Built** (#116) for Node; the .NET compare joins with J07-4 | `design vs tests: <app> flows` lines in the VM and CI; a broken log fails both |
| J07-4 | lead, then worker | The C# recorder and flow logs, from the use case on (D41); the writer in `Library/Main.cs` only (D50), C# tests read-only. Built (#122): the lead's gates and tests (D50's gate, also over Commons and the factories; the C# test rule; the .NET job's `Flows (G5)` step), then the worker's recorder; VM runner r10 (.NET tests write to the shared log directory) and `"dotnet": "from-use-case"` in the VM's apps.json installed | The C# logs pass `flows.ts --app dotnet=from-use-case` |
| J07-6 | lead, then worker | SQLite writer contention on two lending connections in each port (#175) | A competing dispatcher receives `SQLITE_BUSY` before running a handler. After the writer commits, the competing dispatcher drains the compensation and reaches the duplicate-hold flow’s final state. |
| D-0 | lead, then worker | Node's demo adapter (D48): the routes the frontend needs beyond the hold (add a book and a copy, create a patron, the daily sheet, the live log over Server-Sent Events) at the composition root, diagram first and marked as demo scaffolding. Three things J07-3 leaves to this step (its review R7): the server drains the outbox after each request (today only tests call `drain()`); `main.ts` may not import `node:http` (D46), so the routes are composed with lending's in a way G2 allows; and the live log needs a streaming response, which the synchronous `HttpHandler` cannot give | The routes' tests pass; the frontend's use cases run against Node |
| D-0 first live hold | Codex | [Local Node sample](architecture/demo.md) for one hold. The page shows the real HTTP result, recorded messages and library state (#178). | A socket test places the hold, compares its five messages with the shared diagram, then checks the copy, patron and sheet. |
| D-1 | lead | ASP.NET Core in the worker VM (D44): a fresh security review of the assemblies the API needs, then the allow-list change (the runner after r9) | Review approves; the VM refuses any other ASP.NET Core assembly |
| D-2 | lead, then worker | The local two-backend hold and HTTP parity tests are in #179. The remaining .NET HTTP API: the same routes and JSON as Node's, and the live log over Server-Sent Events | The same HTTP tests pass against both backends |
| D-3 preview | Codex | [Recorded replay](../demo/duplicate-hold.html) of the duplicate-hold flow in Node and C#. | Switch recordings, follow the shared diagram and inspect the outcome checked by each flow test (#176). |
| D-3 | Codex (GUI) | The frontend: one static page, a backend switch, the use cases (add a book and a copy, create a patron, place a hold, the daily sheet) and the live event log | The owner tries it against both backends locally |
| D-4 | lead | Cloudflare: one Worker serving the page and routing `/api/node/*` and `/api/dotnet/*` to one Container instance per visitor session, deployed by GitHub Actions to the dashecorp account (D43); a threat model and limits (instances, rate) reviewed before it goes live. **Workers Paid is active** on the Cloudflare account that holds the dashecorp.com zone: "Current plan" under Paid ($5/month plus usage, Containers included), read by the lead in the dashboard (Workers plans) on 2026-11-30 after the owner signed in | The owner uses the `workers.dev` demo end to end and switches backend |

Owner actions before D-4: the Workers Paid plan on the dashecorp account, and a CI deploy credential
held by GitHub Actions (no personal token). The [deployment proposal](architecture/cloudflare-demo.md) records #190’s session limits, release permissions and rollback.

## P2: the pilot slice

The thinnest path that exercises every hard part:
**add a copy → place a hold → duplicate hold → compensation**.

- Gates **G1–G5 and G7**, each with a broken fixture (G6 waits for P3).
- Flows `add-book-instance`, `place-on-hold`, `duplicate-hold`, executed by tests, with final-state
  assertions.
- Outbox with the delivery rules in [Verification](verification/README.md#event-delivery), and its
  crash tests.
- Both [concurrency tests](runtime.md#concurrency-two-different-tests) cover the duplicate-hold outcome, first with one dispatcher and then with two competing SQLite connections.

## P9: the C# port, step by step

The same pilot slice as P2, in `apps/dotnet` (ADR 0008). Each step is one worker job or one lead step, ends
green in the worker VM and in CI, and is reviewed before the next starts. Updated by hand (lead, 2026-11-29).

| Step | Who | What |
|---|---|---|
| P9-1 | worker | Commons without SQL: result, errors, event, bus with manifests, outbox and receipt ports with their memory adapters, dispatcher; the worker's own tests, mirroring `apps/node/test/commons`. Done: P9-1a (#65: result, errors, event and ports, branch id, tables) P9-1b (#67: bus, a first dispatcher, memory adapters, port contracts) and P9-1c (#71: the 15 dispatcher tests; the dispatcher needed no change). **P9-1 is done: .NET 56 tests.** |
| P9-2 | lead | The SQL capability (`owner-sql.ts`) and the SQLite adapters in C#: security code, so the lead writes it and fresh security reviews follow until one approves (as J06-A). **Done** (#75): a design review and four security rounds, approved; the gate's C# placement rules; runner r8 (D36); D37; .NET 121 tests. |
| P9-3 | lead, then worker | Catalogue: the lead writes the S1-S2 and event-delivery tests in C# (D35), the worker writes the module to pass them. **Done** (#79): the module, the outbox contract on the catalogue database, P9-2's S23 and S29; review APPROVE; .NET 141 tests |
| P9-4 | lead, then worker | Lending: patron, book, daily sheet and patron profile, the same way (S3-S22). **Done** (#83): the lead's 37 ported tests and 24 gap tests (D35), test access to internals (D38), three worker jobs; a review (R1, P1: a Regular-only limit applied to everyone) and a confirm, every finding above P3 fixed against a failing test; .NET 219 tests. |
| P9-5 | lead, then worker | `main` and the three flow tests (add-book-instance, place-on-hold, duplicate-hold). **Done** (#88): the lead's 8 ported tests first (D35), the worker's composition root in one round, a fresh review APPROVE; .NET 227 tests. |
| P9-6 | lead | The C# extractor (modules and lending components from namespace references, events, tables) feeding the same comparer, and a gate that every Node test title has a C# test of the same name. **Done** (#90): an undesigned C# edge fails the check (D39), with one C#-only allowance for the lending root (D40); modules come from namespace references, not project references ("built" means used, as in Node; the compiler and the pinned project files already refuse an undeclared reference) |

## Evidence features (D13)

Each answers "how do you know?" with an artifact rather than a claim.

| Feature | What it produces | When |
|---|---|---|
| **Intended vs actual** (built, #21) | `node tools/verify/extract.ts` writes the module, component and event diagrams as the code has them (from the gates' own graphs), stamped with the commit, and a diff against the approved contracts. With G5, the recorder adds the observed runtime view: intended, extracted, observed | after J04 |
| **Review findings files** (built, #21) | `docs/reviews/<job>.md` per job: each finding with severity, `file:line`, rule, reviewer, disposition (fixed, accepted with reason, rejected with reason) and the base and head commit it was raised against | from J03, backfilled |
| **Exceptions** | Every gate waiver, starting with the G6 clone baseline, records owner, rationale, scope and expiry; an expired exception fails its gate | with G6 (P3); the format now |
| **Reuse plan** | Every plan job lists the existing code it inspected and what it will reuse or extend; review checks the plan against the diff | from J05 |
| **Capability IDs** | Scenarios S1–S26 keep stable IDs linked to their flow and test; a generated table shows which have a passing acceptance test | with the pilot slice (P2) |

**Measured:** review minutes per accepted change, defects caught by gates versus by review, gate
false alarms, CI time, worker requests and cost per accepted change.

**Kill criteria:** if review effort does not fall, or false alarms dominate, change course before
P3.

## Risks

- **Nothing is claimed before it runs.** A phase's claims become present tense only when its tests pass.
- **Shared misunderstanding.** Claude drafts the diagrams and scenarios and reviews the code.
  Counter: every ported test cites its Java spec, the scenario table is approved before porting, J01
  is an independent re-derivation, and a mutation smoke test checks the policy tests.
- **Findings F1–F13 come from reading, not running.** Running the Java suite would confirm them,
  but it means executing third-party code and its dependencies, which needs its own review.
- **`node:sqlite` is experimental** in Node 24/25. Acceptable for the pilot; P7 moves to PostgreSQL.
- **One worker at a time.** The full port is about a dozen jobs; calendar time is days.
