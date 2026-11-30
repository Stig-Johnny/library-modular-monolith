---
title: The AI worker
status: updated by hand 2026-11-29 (reviewed 2026-11-26)
---

# The AI worker

## Boundary

As built and verified on 2026-11-26:

- **DeepSeek** (`deepseek-flash`) runs as an OpenCode 2.2.6 agent in its own Linux VM: no shared folders, no
  internet, no credentials, no push rights. Its only way out is a capped, metered gateway on the host, which
  holds the key. The VM holds only the gateway's worker token, never the API key.
- **Two accounts.** OpenCode runs as `worker`; its only shell is a fixed `repo-tool` (git inspection and the
  checks: tests, gates, types, or all three). **Repository code runs as a second account, `checker`**: each check goes through a root-owned socket
  to a fresh systemd unit that cannot read either credential or the worker's home, cannot reach the OpenCode
  API, the gateway or SSH, cannot write the checkout, and is killed with all its children when it ends.
- **Config cannot be changed from inside.** Project and user OpenCode config are disabled, formatters are off,
  and edits to config and instruction files are denied.
- Each job is bounded: a `plan` step (5 model steps) reviewed by Claude, then a `build` step (15 steps), then the
  patch is exported and reviewed again. **Generated code runs only in the VM and in CI**, never on the host.
- **Protected paths:** a patch touching `docs/architecture/**`, `tools/verify/**`, a .NET build file in
  `apps/dotnet` (the files `tools/verify/dotnet-build-files.ts` pins) or a ported test's expected values needs
  the owner's approval (ADR 0005).

**Verified:** the VM's own verifier passes 44 of 44 checks. A hostile probe run as repository code was refused
everything: both credential files and the worker's home (`EACCES`), the checkout and `.git` (`EROFS`), the
OpenCode API, the gateway and SSH (`ECONNREFUSED`), the internet (`EHOSTUNREACH`), and its detached child was
killed at the end of the check. An independent review (Codex) found six weaknesses in the first build of this
boundary; all six were fixed before the first job. A second review of the fixes found no high-severity
issue and four medium ones, all fixed the same evening: a check now passes only on a framed final result
that repository code cannot forge (a probe that printed a fake result and killed the runner was reported as
failed), check output is streamed and capped, scratch space is a 256 MB tmpfs, and the verifier and the
client start in places the worker cannot write. A third review (Fable) of those fixes found them sound, had
`/dev/shm` and shared memory made private to each check, and judged the boundary fit for bounded jobs on this
repo. Open by decision: the OpenCode client inside the VM still runs as root.

**Type checker (2026-11-27, D16):** TypeScript 6.0.3 (the approved tarball, sha256-checked on the host and
in the guest) is unpacked root-owned and read-only at `/opt/library-worker/typescript`; the check
runner refuses to start it unless `lib/tsc.js` and `lib/_tsc.js` match their pinned hashes. Nothing
from it runs on the host. The verifier passes 44 of 44 checks with it installed.

**.NET and Java toolchains (2026-11-28, D24, D27):** the .NET SDK 10.0.404, Temurin JDK 25.0.5.1+2, the
reviewed NuGet sets (a local feed of exactly 15 packages) and the two Java jars, with sqlite-jdbc's native
library pre-extracted, are installed root-owned and read-only in the VM, each checked against its pinned hash
on the host and again in the VM. The check runner gained `dotnet` and `java` checks, and `all` runs every app
that exists. Each app is copied into the check's private scratch space first, every policy check reads the
copy, the .NET build files must equal a root-owned pinned set, and only pinned build files, `.cs` and `.md`
files with plain ASCII names are allowed in the .NET tree. Between stages the runner kills every leftover
process in the check's unit and empties its scratch space, except the flow logs (runner r9, J07-5: one
directory the flow tests write and a last `flows` stage compares with the diagrams, emptied when a check
starts; which apps it compares is root-owned; r10, J07-4: the .NET tests write there too). Since runner r11
(V-6, D53, TypeScript review addendum 6.13) every checkout's `node_modules` is a directory holding one link,
`typescript`, to the root-owned reviewed install, and the runner refuses the verify and test stages unless
`typescript.js` and its `package.json` resolve to those root-owned files with the pinned hashes (two fresh
reviews; a fake link is refused). Before tests run it scans the built class files and
assemblies for banned calls (best-effort, D28). Six fresh security reviews came before the install (ledger:
[reviews/P9P10-sandbox.md](reviews/P9P10-sandbox.md)). **Verified:** the VM's verifier passes 57 of 57 checks;
the Node checks still pass under the hardened unit; a probe test showed the unit's process list is readable,
its no-exec scratch is mounted no-exec, the OpenCode API and the gateway are unreachable from a check, and new
namespaces are refused.

**First .NET build (2026-11-29, #51):** the lead's protected build files in `apps/dotnet` are pinned in the VM
and in `tools/verify/dotnet-build-files.ts`, which runs before any `dotnet` command. `repo-tool check all` passes
with the .NET stages: the build has no warning, MSTest runs the one toolchain test (the reviewed SQLite 3.54.0
is the one loaded), and the build peaks at about 163 MB of the 384 MB scratch. The first locked restore showed
that hand-made lock files were wrong (NuGet hashes a package without its signature); the committed ones are
NuGet's own, and the lead derived the same 15 hashes independently. Six negative controls failed as they
should: a collection expression (the gate refuses it; with the gate removed, the VM's scan of the built
assembly refuses it), one test too few, a wrong SQLite version, a changed pinned file with the gate removed, and
a build file in the repository root. No Java build has run, and none is planned (D54: P10 reads the original Java only); CI builds .NET in the required `dotnet` job.

**First-run checklist (2026-11-29):** every drafted .NET and Java refusing fixture is refused by the VM's scan
of the built output before any test runs, even with the repository gate removed. The run and five fresh reviews
found what the drafts could not: plain array initializers were refused (fixed), and test code could still fake a
green result by calling a member through its name (`dynamic`, expression trees, Visual Basic late binding,
XSLT, MSTest's `DynamicData`). Each route was shown to work on the previous runner and to be refused on the
next. The runner now allows a repository assembly to reference only a short list of assemblies, and a .NET
pass needs MTP's own summary with the exact test count. Under D33 the remaining ways to fake a result are
follow-ups; the boundary had no finding. The Java database driver is a named module that needs one more JDK
module (owner ruling D32, done before P10). Ledger: [reviews/P9P10-sandbox.md](reviews/P9P10-sandbox.md#first-run-2026-11-29).

**What a passing check proves (2026-11-28, D28).** The hard guarantees are the boundary above and the
pinned toolchain and build: repository code cannot leave the check, reach the network, keep anything for the
next check, or change a trusted file. Against a worker that deliberately fakes a result from inside its own
test process, results are protected best-effort: the check runner refuses known tricks (process exit, native
calls, reflection, and for .NET and Java a scan of the built output), but such a ban list is never complete,
and the Node checks have the same limit. So a green check is evidence of quality, not proof against a
dishonest worker: the lead's line-by-line read of every patch, the repository gates and CI remain the
controls that decide.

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
| J06 | Pilot slice in four jobs (J06-A to J06-D, see [Verification](verification/README.md#sqlite-and-the-pilot-slice-j06)): SQLite adapters, catalogue, patron and book, dailysheet and flows | P2 |
| J07 | G5 recorder and the three pilot flow tests; the `patronprofile` HTTP endpoint; crash and concurrency tests (version conflict with two dispatchers) | P2 |
| J08–J13 | P3 to P6 | later |
| P9-1a | C# commons, first part: result, errors, event and ports, `LibraryBranchId`, the table list, and the 7 matching Node tests ([plan](00-plan.md#p9-the-c-port-step-by-step)) | P9 |
| P9-1b | C# commons, second part: the event bus, a first dispatcher, the memory adapters and the port contracts, with the 13 bus and 17 contract tests | P9 |
| P9-1c | C# commons, third part: the 15 dispatcher tests, against the dispatcher of P9-1b | P9 |
| P9-3 | The catalogue module in C#, against the lead's catalogue tests (D35) | P9 |
| P9-4 | The lending module in C# (patron, book, daily sheet), against the lead's lending tests (D35, D38) | P9 |

## Job ledger

Updated by hand after each job. Cost is what the gateway accounted for the job's model requests.

| Job | PR | Worker requests | Worker cost (USD) | Steps used | Review catches | Gate catches |
|---|---|---|---|---|---|---|
| J02 plan | #11 | 4 | 0.015 | 4 of 5 | 8 open questions answered as rulings R1–R9 | — (no gates yet) |
| J02 build | #11 | 15 | 0.115 | 15 of 15 (stopped before its green run) | 5 error paths without a fixture; a capitalised marker skipped silently | — (no gates yet) |
| J02 fix | #11 | 19 (two rounds: 15 + 4) | 0.180 | 15 of 15, then 4 of 15 | Code review (S1–S6): flowchart named `flow`, nested fences, count-only tests, no line numbers per edge, no exported lookup | — (no gates yet); its own fixture table turned red when round 1 skipped the tests |
| J03a plan | #14 | 4 | 0.016 | 4 of 5 | 8 questions answered (R1–R8); one reversed `path.relative` corrected before the build | — |
| J03a build | #14 | 16 | 0.205 | 16 of 15 (cap reached after its green run) | Regex literals with a quote or backtick could hide later imports (fixed by the reviewer, proven by a negative control) | — |
| J03b plan | #14 | 5 | 0.023 | 5 of 5 | 1 ambiguity (one violation per edge) | — |
| J03b build | #14 | 15 | 0.182 | 15 of 15 | 2 rules without a fixture (type-only imports, commons); fixture table not tied to the folders | — |
| J03c build | #14 | 11 | 0.115 | 11 of 15 | G2 copied G1's helpers: the clone G6 would flag; extracted to `gate.ts` by the reviewer | — |
| J03 fix | #14 | 45 (three rounds of 15) | 0.962 | 15, 15, 15 | Code review B1–B2, S1–S7: imports inside `${}` and loading without an import (`process.getBuiltinModule`, `eval`) passed both gates; URL vs path; symlinks; `database.ts` wiring. Reviewer then found `?`/`#` in specifiers and a face rule too wide | — |
| J04a plan | #18 | 5 | 0.044 | 5 of 5 | 6 points answered (R1–R6) | — |
| J04a build | #18 | 30 (15 + 15) | 0.501 | two rounds | An unreadable manifest crashed `all.ts` instead of failing G3 | — |
| J04b build | #18 | 39 (16 + 15 + 8) | 0.827 | three rounds | The factory did not own its components' tables, so `CREATE TABLE books` in `database.ts` failed; an upsert's `DO UPDATE SET` was read as a table | — |
| J04 fix | #18 | 46 (15 + 15 + 16) | 1.023 | three rounds; listed its reuse plan first (D13) | Code review: `db.sql<Row>` templates never scanned; quoted names, commas after JOIN, `IN books` and CTE-shadowed targets passed; escapes cooked at runtime; G3 missed template-literal events and duplicate keys | — |
| J05x build | #21 | 25 (15 + 10) | 0.411 | two rounds; listed its reuse plan first | `built` counted undesigned edges too ("Built 7 of 6"); a copy of `edgeSet` | — |
| J05 plan | #23 | 5 | 0.030 | 5 of 5 | Open points answered as rulings R1-R10 | - |
| J05 build | #23 | 27 (16 + 11) | 0.458 | two rounds | An event could overtake an earlier, still-retrying event of its aggregate; the worker's own dead-letter test encoded it (fixed by the lead) | - |
| J05 fix | #23 | 60 (four rounds of 15) | 1.143 | four rounds; asked three questions, answered as rulings | Code review B1, S1-S9: dispatching before `seal()` lost events; receipts checked outside the transaction; backoff only in the test adapter. Lead then found a live modules map and a too-broad duplicate-receipt catch | - |
| J05 fix 2 | #23 | 37 (15 + 15 + 7) | 0.584 | three rounds | Code review B2: crash tests missing. Its first crash tests wrapped the wrong outbox; re-review found a module-order test that could not fail (fixed by the lead) | - |
| J06 plan | #24 | 5 | 0.024 | 5 of 5 | Split J06 into four jobs; 7 questions, answered as rulings (complete manifests, HTTP and version conflict to J07) | - |
| J06-A build | #24 | 23 (15 + 8) | 0.439 | two rounds | Lead security review: a string literal in a table position read another owner's table; three fresh security reviews then found dbstat via unknown names, INSERT OR ROLLBACK, grouping parentheses, a WINDOW alias and a WITH name as a write target (all fixed by the lead, each with a negative control) | - |
| J06-B build | #24 | 46 (15 + 16 + 15) | 0.700 | three rounds, stopped at the step limit | Found that the brief contradicted G1 (a factory may not import module.ts) and asked; transaction literals needed a G4 rule | - |
| J06-B build 2 | #24 | 34 (15 + 13 + 6) | 0.576 | three rounds | Lead review: the face wrote to the outbox past the bus's manifest check, and read Date.now() instead of an injected clock (fixed by the worker in round 3) | - |
| J06-C1 build | #24 | 50 (15 + 15 + 16 + 4) | 0.792 | four rounds; one denied shell call (a pipe after `repo-tool`) | Behaviour right first time (S3, S16-S20, F2); lead read found nine code-standards findings, Q1-Q9 in [J06](reviews/J06.md), for a quality job | - |
| J06-Q1 build | #24 | 31 (15 + 16) | 0.567 | two rounds; round 1 only read | Refactor right first time (Q1, Q2, Q4 and catalogue's smells). Its shell cannot delete files, so the lead removed an emptied file and added the reason for a moved cast | - |
| J06-Q2 build | #24 | 32 (16 + 13 + 3) | 0.535 | three rounds; round 1 only read, round 3 repeated its report | Q3, Q5-Q8 right first time; lead removed three copies it left (parsers, "if not ok, throw" pairs) and a needless wrapper | - |
| J06-C2 build | #24 | 51 (16 + 16 + 15 + 4) | 0.942 | four rounds; round 3 ended without running the checks, round 4 ran them green | Behaviour right first time (S4-S12, S19, F1, F10-F12); lead read found R1-R6 for a quality job, see [J06](reviews/J06.md) | - |
| J06-Q3 build | #24 | 40 (15 + 15 + 10) | 0.764 | three rounds; round 2 had six failed edits it recovered from | R1-R6 fixed as briefed; no lead fixes needed | - |
| J06-Q4 build | #24 | 91 (six rounds) | 1.293 | six rounds at the step limit, not finished | 103 findings in one brief did not fit 15 steps a round; it edited two forbidden files the lead's brief also listed errors in (read: equivalent) | G6, G8, tsc (new) |
| J06-Q4b build | #24 | 77 (five rounds) | 1.302 | five rounds, not finished | Removed a clone by writing an unused overloaded generic validator and left an import to a function that did not exist | G8, tsc |
| J06-Q4c build | #24 | 15 | 0.114 | one round | Exactly the briefed edit, nothing more | - |
| J06-D build | #24 | 66 (five rounds) | 1.084 | five rounds; first job on the template, against lead-written tests | Gates passed before hand-over; lead read found D1-D3 (one caused by the lead's brief) | G6, G8 and tsc during its own runs |
| J06-D fix | #24 | 26 | 0.266 | two rounds | D1-D3 fixed as briefed | - |
| J06-R-A | #24 | 83 (six rounds) | 1.493 | six rounds | Fresh-review findings in catalogue, commons and test support, as briefed (B1's tests, contracts on the real factories, own keys in the bus) | - |
| J06-R-B | #24 | 81 (six rounds) | 1.481 | six rounds | Fresh-review findings in lending and main.ts, as briefed; removed the one G6 exception its fix made stale (protected file, accepted) | G8 (stricter) |
| J06-R-C | #24 | 45 (three rounds) | 0.790 | three rounds; stopped with a type error in a file it had emptied (the lead deleted it) | Second-review findings as briefed; its report (not the tests) said which change would make each new test fail | - |
| J06-R-D | #24 | 20 (two rounds) | 0.160 | two rounds | Third-review nits N-1 and N-5 as briefed | - |
| P9-1a build | #64 | 25 (two rounds) | 0.356 | two rounds; the first .NET job; round 1 used all 15 steps | Lead read: none. Fresh review: an id type that `default` builds unvalidated, and no stated payload value types (both from the lead's brief), and six small ones (three fixed, three follow-ups) | The .NET check: a missing event field threw the wrong exception in round 1; a ported Node test caught it and the worker fixed it before hand-over |
| P9-1a fix | #64 | 10 | 0.030 | one round | The review's two P2s and three P3s, as briefed | - |
| P9-1b build | #66 | 29 (two rounds) | 0.477 | two rounds; round 1 used all 15 steps | Lead read: B1 and B2 (handler lists castable to a mutable array; `Run(Action)` written per implementation), and D1 (a backoff shift that wraps past 63 attempts). It wrote the dispatcher, which the brief did not ask for but one bus test needs (the brief's gap) | The .NET check: two event tests that built bad payloads through the newly strict `NewEvent` failed; the worker built those events directly |
| P9-1b fix | #66 | 26 (two rounds) | 0.515 | two rounds; round 1 used all 15 steps | The review's four P2s (three ported or briefed tests checked less than Node or the brief; the payload rule could be bypassed) and three of its P3s (B1, B2, D1), as briefed | - |
| P9-1b fix 2 | #66 | 9 | 0.021 | one round | The confirming review's P2-1: no test guarded the payload rule's safe range | - |
| P9-1c build | #70 | 22 (two rounds) | 0.408 | two rounds; round 1 used all 15 steps and wrote nothing (one 40,000-character write past the output limit; the brief template now caps a write at 14,000 characters) | Lead read: L1 (a manifest helper with an unexplained `!` that accepts a component without a type). Fresh review: APPROVE, all 15 tests faithful; R1-R4 P3 follow-ups | - |
| P9-3 build | #78 | 30 (two rounds) | 0.668 | two rounds; round 1 used all 15 steps and wrote nothing: the lead's brief asked for sub-namespaces that the lead's test does not import (the brief template now asks the lead to check the brief's names against its tests) | Lead read: L1 (an Open wrapper written to dodge the gate's rule), L2 (the title and author rule in two places; the brief's wording), L3 (a third ModulePorts copy; the lead's to fix in Commons) | The repository gate: `Open` named outside the factory file |
| P9-4 build | #82 | 69 (six rounds) | 1.598 | six rounds: one reading, two writing, three building; all 195 tests green | Lead read: W1-W14 (seven P2: the facade without its queries, internals made public, the duplicate check out of order, PatronType trimming, one publish helper split into five with other aggregate and correlation ids, two missing ORDER BYs). Fresh review: R1 (P1, the five-hold limit applied to researchers), R2-R3 (P2), R4-R12 (P3), and 12 test gaps in the lead's tests | The repository gate: none |
| P9-4 fix | #82 | 61 (four rounds) | 1.023 | four rounds, against the lead's 23 gap tests; 218 green | W1-W14 and R1-R12 as briefed; R5, W3 and the facade's sheet queries left open (P3) | The lead's gap tests: 14 failed on the first patch |
| P9-4 fix 2 | #82 | 12 | 0.060 | one round | The confirming review's C1 (P2: a parse order the fix had changed) against the lead's new test, and five P3s | - |
| P9-5 build | #88 | 11 | 0.123 | one round (11 of 15 steps); all 227 tests green | Lead read: W1-W4 (P3: two comments, a database left open when an open or a close fails, as in Node). Fresh review: APPROVE, Main.cs step by step and the 8 ported tests value by value as Node; R1-R3 P3, five test gaps that Node shares | - |
| P9 P3 sweep | #95 | 19 (two rounds) | 0.251 | two rounds; round 1 used all 15 steps with item 9 and the checks left, round 2 four steps; 227 green | Lead read: none above P3. Fresh review: APPROVE; S1-S7 P3 (S1, S3 comment fixes by the lead), test gaps G1-G2 | The P9-6 extractor: none |
| C# layers fix | #94 | 10 | 0.084 | one round; 227 green, DOTNET 0 against the lead's real-tree target of 0 | Lead read: none. Fresh review: the worker's fix correct and minimal | The new C# G2 found the three layer violations the job fixed |
| J07-3 build | #112 | 32 (three rounds) | 0.459 | round 1 (j07-3-build) used all 15 steps reading and planning and wrote nothing (closed rejected; its plan was right and it found a G6 clone in the lead's own test-parity.ts); round 2 (j07-3-build-2, restarted with the plan and a cap of 8 reading steps) wrote all 9 files in 15 steps; round 3 ran the check once: 370 green on the first run | Lead read: L1-L5 (P3: a commons type re-export, a string match, no drain, two imports, a character limit). Fresh review: R1 (P2, older than the job: no upper bound on numberOfDays; fixed by the lead in both ports, D49), R2-R10 P3 | G6 caught the lead's own clone before the worker wrote anything |
| J07-4 build | #127 | 40 (three rounds: 15 + 16 + 9) | 0.718 | round 1 used all 15 steps reading and wrote nothing, but asked the right question (a required recorder parameter would break the existing scenario tests; ruled optional); round 2 wrote all seven files in 15 steps and stopped at three DOTNET findings the lead's brief caused (it named JSON types in `Main.cs`, whose rule refuses them; ruled: Commons formats the line); round 3 (9 steps) fixed them, renamed `Open` to `StartFlow` after the build-file rule read it as a database open, and ran 230 .NET tests green | Lead read: none above P3 (N1: a comment cites flow-recorder.ts, not main.ts). Fresh review: APPROVE, no P1 or P2; its P3s are about the lead's gates (R1, R2), not the worker's patch | - |

**J02 totals:** 38 worker requests, USD 0.31; 2 accepted worker patches (build, fix) plus 1 reviewer commit (5 fixtures, 1 fix). Follow-ups: #9 (type-checking for G7), #10 (G5 comparison rule).

**J03 totals:** 96 worker requests, USD 1.50; 4 accepted worker patches plus 5 reviewer commits. A second code review found three more lexer routes (a lone CR ending a comment, unicode escapes and spread around the hazard list, an unrecognised export dropping its edge); the reviewer made the scanner fail closed there and added `--disallow-code-generation-from-strings` to every check. A long fix round costs more per request: each round re-reads a growing context (USD 0.20, 0.35, 0.41).

**J04 totals:** 120 worker requests, USD 2.39; 3 accepted worker patches plus 2 reviewer commits.

## Summary per phase

Updated by hand, 2026-11-30, by the lead, summed from the job ledger above and the first-pass table
below (V-4, D52). A job is one ledger row that built or fixed code; "rework" rows fix findings in an
earlier job's patch (fix, Q and R rows, the P3 sweep). Lead lines are lines the lead wrote inside the
worker's jobs; the lead's tests-first lines are counted in the first-pass table, not here.

| Phase | Jobs (rework) | Worker requests | Worker cost (USD) | Cost per job | First-pass lines | Findings above P3 | Per 100 lines | Lead lines in jobs |
|---|---|---|---|---|---|---|---|---|
| P2 (J02 to J06) | 30 (16) | 1,224 (and 6 plans) | 20.16 | 0.67 | 4,902 (J06 only) | 25 | 0.51 | 44 |
| P9 (the C# port) | 13 (7) | 333 | 5.61 | 0.43 | 5,367 | 20 | 0.37 | 6 |
| J07 (J07-3, J07-4) | 2 (0) | 72 | 1.18 | 0.59 | 552 | 0 | 0 | 6 |

**Baseline.** No like-for-like baseline exists yet. The nearest is J07-2 against J07-4: the Node flow
recorder (J07-2) was written by an Opus agent and needed eight fresh review rounds, most of them on
the new test rule it also wrote; its C# twin (J07-4) was written by the worker against the lead's tests and
gates and passed its first review. They are not the same task (J07-4 ported a reviewed design), so
this shows what tests-first and a precise brief buy, not which model is better.

## First-pass quality

Updated by hand after each job (D19). A finding is a code-standards finding in the worker's first
patch for the job, counted at the lead's read; lead lines are lines the lead wrote in the job's
fix commits.

| Job | Changed lines (first patch) | Findings | Per 100 lines | Lead lines | Causes, and what now prevents them |
|---|---|---|---|---|---|
| J06-C1 | 996 | 9 (Q1-Q9) | 0.9 | 0 | Copies (G6, inventory in the brief); silent fallbacks and unchecked casts (checklist; `as` rule); wide face (unused-export rule); weak tests (no `assert` inside `if`; mutation smoke) |
| J06-Q1 | 407 | 0 | 0 | 1 (and one emptied file deleted) | It cannot delete files; a moved cast lost its reason (checklist) |
| J06-Q2 | 773 | 4 | 0.5 | 43 added, 67 removed | Copies it created itself (G6) |
| J06-C2 | 1,424 | 7 (R1-R7) | 0.5 | 0 | Copied book's helpers an hour after Q2 tidied them (G6, inventory); unused ports (unused-export rule, `noUnusedLocals`) |
| J06-Q3 | 520 | 0 | 0 | 0 | - |
| J06-Q4, Q4b, Q4c | about 300 | 2 (a speculative generic validator; a dangling import) | about 0.7 | 0 | Big lists split by file; "the smallest change, no generic function" in the brief; G6 exceptions for shared shape without shared knowledge |
| J06-D | 482 | 3 (D1-D3; D1 caused by the brief) | 0.6 (0.4 from the worker alone) | 0 (lead wrote the tests first: 249 lines) | Remaining kinds are judgement (a silent skip boxed in by the brief, knowledge repeated below G6's threshold, unnamed numbers), not the copy, cast, face and test patterns of C1 and C2 |
| P9-1a | 388 | 2 at the fresh review, 0 at the lead's read (both caused by the lead's brief) | 0.5 (0 from the worker alone) | 0 (the lead set the test count first: 1 line) | A struct shape and unstated payload types in the brief (now rules in the brief template: ids are sealed record classes; payload values are string, long or null). The worker's own slip, a missing field, failed a ported test in its own run |
| P9-1b | 1,647 | 5 at the fresh review (T-1, T-2, T-4, P-1, T-3), 3 at the lead's read (B1, B2, D1) | 0.5 | 0 (the lead set the test count) | Ported tests that kept the names but dropped checks (now: the review compares every ported test with its original); a brief that left the payload rule one-sided and did not see that a bus test needs the dispatcher |
| P9-1c | 981 | 0 above P3 (L1 and R1-R4 are P3 follow-ups) | 0 | 0 (the lead set the test count) | No ported test checked less than Node this time (the brief listed every name and asked for every assert). The only slip, a write too long for one call, is now a template rule |
| P9-3 | 399 | 3 at the lead's read (all P3; L2 from the brief) | 0.8 | 0 (the lead wrote the tests first: 258 lines) | A brief whose names contradicted the lead's tests; a gate rule answered with a wrapper instead of a cleaner shape |
| P9-4 | 1,496 | 10 above P3: seven P2 at the lead's read (W1, W2, W4, W5, W9, W10, W11), one P1 and two P2 at the fresh review (R1, R2, R3); 16 P3 | 0.7 | 0 (the lead's tests: 1,665 lines first, 849 more for the gaps; both drafted by fresh Claude Opus agents and read by the lead) | Behaviour the lead's tests did not pin (policy order, ids and correlation, query order, a Regular-only limit): the worker filled each gap with its own reading of the Node code. Now: the brief's API spec names the order of every step, and a review lists the test gaps before the fix job |
| P9-5 | 147 | 0 above P3 (W1-W4, R1-R3 are P3 follow-ups) | 0 | 0 (the lead wrote the 8 tests first: 247 lines) | The brief gave every type, member, step order, constant and message; nothing was left to the worker's reading of the Node code |
| P9 P3 sweep | 283 | 0 above P3 (S1: a comment deleted that the brief did not ask for; S2: CreateLibrary's cleanup without a finally) | 0 | 6 (two comments) | The brief named every change and its comment; the worker kept to it |
| C# layers fix | 26 | 0 | 0 | 0 (the lead set the target test first) | A brief naming each file, signature and move |
| J07-3 | 332 | 0 above P3 (R1 was a defect in the existing use case, not in the worker's patch) | 0 | 6 (two P3 fixes: the root's HTTP types, one import) | A brief naming every file, route, status code, record and message; a restart note with the earlier round's plan and a cap on reading steps when a round spent its steps reading |
| J07-4 | 220 | 0 above P3 (N1: a wrong file named in a comment) | 0 | 0 (the lead's half first: gates and the 3 recorder tests, written by an Opus agent and read by the lead) | Both stalls were the lead's brief: an unchecked "required" against the existing tests, and a type the target file's gate role refuses; briefs are now checked against the target file's gate role first |

So far the worker fixes everything a precise list names, and repeats the same patterns when the
list is absent. J06-D is the first job built under the new gates and brief.

