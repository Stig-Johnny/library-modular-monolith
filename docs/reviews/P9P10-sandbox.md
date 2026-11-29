---
title: "Review findings: .NET and Java check stages in the worker VM"
description: "Redacted ledger of six fresh security reviews and the lead's own rounds on the per-app .NET and Java check stages of the isolated worker VM: verdicts, findings R1 to R36 and rulings, how each is tested, and what stays open."
type: review-record
audience: owner, reviewers, anyone changing the worker sandbox
updated: 2026-11-29
---
# Review findings: .NET and Java check stages in the worker VM

The isolated worker VM gains per-app check stages for .NET and Java, next to the existing Node stage. The owner's scope decision, verbatim: "Boundary hard, results best-effort (Recommended)" (D28 in `docs/decisions-log.md`). The boundary and the pinned toolchains must hold. Results against a deliberately dishonest worker are best effort, because the lead's read and CI are the hard controls for results.

## Verdicts

Each reviewer is a fresh Claude Opus 5.5 (`claude-opus-5-5`), read-only, with a new context. None of them ran .NET, Java or the VM. They read sources as data and ran host probes. Rounds 2 and 3 were written by a Claude Opus 5.5 drafting agent. Rounds 4 to 6 were written by the lead itself.

| Round | Reviewer | Looked at | Verdict | Blocking finding |
|---|---|---|---|---|
| 1 | fresh review 1 | the first drafts, after the lead's own read (L1-L3, F2, F4, T1, N1) | approve with changes | R1 (P1) |
| 2 | fresh review 2 | round 2 fixes | approve with changes | R15 (P1) |
| 3 | fresh review 3 | round 3 fixes | approve with changes | R29 (P1) |
| 4 | fresh review 4 | round 4 fixes (lead) | approve with changes | R35 (P1) |
| 5 | fresh review 5 | round 5 fix (lead) | approve with changes | R36 (P1) |
| 6 | fresh review 6 | round 6 fix (lead) | **approve** | none (three optional P3) |

Every P1 was the same kind: an earlier stage, or a file or a name in the repository, changed what the trusted build ran. Each fix got its own fresh review before the next round.

## Findings ledger

Severity is the reviewer's. "Round N" is the round whose code fixed it. "Follow-up" means accepted and not built, under the scope decision above.

| Id | Sev | Finding | Disposition | How it is tested |
|---|---|---|---|---|
| L1 | P3 | The install script moved every staged file, not only the expected names | fixed round 2 (as R6) | host install checks; reviewer read |
| L2 | P1/P2 | Test code can forge a pass in process (exit 0, fake summary) | ruled: no runner control closes it alone; R1 and R2 added; gate rules stay as defence in depth | see R1, R2 |
| L3 | P3 | The required-apps floor starts at Node only | ruled: process; updater is R14 | none |
| F2 | - | A second Microsoft signer fingerprint is needed for one pinned package | ruled: ratified, one certificate and no owners change | reviewer checked the signature bytes |
| F4 | - | Offline restore warns that revocation cannot be checked | ruled: `NUGET_CERT_REVOCATION_MODE=offline`, VM only (became R5) | first-run VM control: no NU3018, locked restore succeeds |
| T1 | - | Bigger scratch space, a noexec scratch dir, longer unit runtime | ruled: accepted, no new exposure | unit checked by the guest verifier |
| N1 | - | Node stages now run gates, then types, then tests | ruled: accepted | smoke |
| R1 | P1 | A process from an earlier stage survives, and can rewrite the pinned build files or the build output | fixed round 2: kill every other process in the unit between stages, refuse if it will not converge | first-run VM control (a lingering rewriter must be gone); reviewer read |
| R2 | P2 | No scan of the bytes that will run | fixed round 2: Java class and .NET metadata scans; deny-lists widened in round 3 (R16-R21) | scan fixtures; real-bytes parse |
| R3 | P2 | Test code could set the SQLite library path | fixed round 2: property and `org.sqlite` references refused | scan fixtures; first-run probe |
| R4 | P2 | A missing protected test count fell back to a floor | fixed round 2: the app's stages refuse; Java needs the exact count | smoke |
| R5 | P2 | NU3018 would fail every offline build | fixed round 2 (F4) | first-run VM control |
| R6 | P3 | Install script staging (L1) | fixed round 2: embedded lists, no symlinks, expected names only | install hash checks |
| R7 | P3 | Unit lacked private network, namespace and syscall limits | fixed round 2: all three added | guest verifier checks the unit; unit probe |
| R8 | P3 | A missing native SQLite file passed silently | fixed round 2: refused | reviewer read |
| R9 | P3 | A malformed counts file gave a traceback | fixed round 2: framed refusal | smoke |
| R10 | P3 | .NET scratch stayed charged while Java ran | fixed round 2: deleted after the .NET test stage | reviewer read |
| R11 | P3 | .NET diagnostics socket in scratch | fixed round 2: diagnostics off | reviewer read |
| R12 | P3 | `.editorconfig` or `.globalconfig` could lower analyzer severity | fixed round 2 inside the copy; outside the copy by R15 | smoke |
| R13 | P3 | Wrong docstring about `.git` | fixed round 2 | none (comment) |
| R14 | P3 | Raising a floor needs a full reinstall | follow-up: a small root-only updater | none |
| R15 | P1 | A file left in scratch (a props file) was imported by the pinned build | fixed round 3: scratch and shared memory emptied before each app; two build flags as defence in depth | smoke; first-run VM control (red before, green after) |
| R16 | P2 | A test could set the platform's exit-code-ignore variable | fixed round 3: setter refused, and any such literal | scan fixtures; first-run fixture |
| R17 | P2 | Test-framework extension points can forge a result | fixed round 3: result types and custom test attributes refused | scan fixtures; first-run fixture |
| R18 | P2 | An accessor attribute reaches any member with no reflection | fixed round 3: attribute and bodiless methods refused | scan fixtures; first-run fixture |
| R19 | P2 | A module initializer, including a polyfilled one, runs before the pinned entry point | fixed round 3: module methods and types in reserved namespaces refused | scan fixtures; first-run fixture (with the warning suppressed) |
| R20 | P2 | Unsafe memory helpers allow memory corruption | fixed round 3: strict mode, no allowance; explicit layout and unsafe vector members refused | 8 scan fixtures; first-run fixtures |
| R21 | P2 | Extension loading reaches native code | fixed round 3: SQLite helper types and load strings refused | scan fixtures; first-run fixture |
| R22 | P2 | Java summary can be forged by a thread or by closing output | follow-up: a pinned launcher whose exit code is the verdict; until then a Java pass is best-effort evidence | none |
| R23 | P3 | Process id can be reused between read and kill | follow-up: pidfd | none |
| R24 | P3 | More refusals (app-context setters, abort exception, test packages, finalization) | follow-up | none |
| R25 | P3 | .NET accepts more than N tests, Java needs exactly N | follow-up: align or document | none |
| R26 | P3 | Docstring wording; a floor of 0 never passes | follow-up | none |
| R27 | P3 | Package DLLs in the output are not hashed | follow-up | none |
| R28 | P3 | Real-compiler fixtures for later rules | follow-up | none |
| R29 | P1 | A `.csproj.user` file is imported by the pinned build | fixed round 4: the .NET tree is an allow-list (pinned files, `.cs`, `.md`) | 2 smoke cases; the round 3 runner fails both; first-run control |
| R30 | P3 | Comments wrongly said `root = true` stops the search | fixed round 4 and 5 in the runner; the pinned file's own comment is left, because editing it changes its hash | none (comment) |
| R31 | P3 | One more user-import flag for parity | follow-up (the fresh home already covers it) | none |
| R32 | P3 | A symlink or malformed input gave an unframed traceback | fixed round 4: caught and refused | malformed-input probes; fuzz of both scanners, 22,200 mutations, no traceback |
| R33 | P3 | Scratch usage measured after the clear | follow-up (a metric only) | none |
| R34 | P3 | Stale comment about the old allowance | fixed round 4 | none (comment) |
| R35 | P1 | A file name with newlines injects compiler switches | fixed round 5: strict name character set | 5 smoke cases; the round 4 runner fails all five; first-run control |
| R36 | P1 | Python `$` matches before a trailing newline, so a directory name could still carry it | fixed round 6: `fullmatch` everywhere | 3 directory smoke cases; the round 5 runner fails them; reviewer ran all 1,114,112 code points |
| Rev5-P3 | P3 | Refuse the attribute Roslyn adds to every unsafe build | fixed round 6 | scan fixture |
| Rev5-P3b | P3 | Module name pattern had the same newline habit | fixed round 6 | smoke (fullmatch) |
| Q1 | - | Does a local copy of the module-initializer attribute bypass the scan? | ruled: yes, missed; fixed as R19 | see R19 |
| Q2 | - | Can a thread print a fake Java summary and pass? | ruled: yes; cheap fixes fail; verdict by exit code is R22 (follow-up) | see R22 |
| Q3 | - | Is the allowance for six compiler-emitted unsafe members acceptable? | ruled: no; strict mode (R20) | see R20 |
| Q4 | - | Is the process sweep sound under read-only control groups? | ruled: sound | first-run VM control that the process list is readable |
| Q5 | - | Do the new unit limits break Node, .NET or the JVM? | ruled: no expected breakage | first-run probes: plain `check dotnet` and `check java` green under the unit |

## First run (2026-11-29)

The lead ran the first-run checklist in the worker VM on `main` after #51, each probe on a local branch that was
never pushed. What the drafts could not show until then:

| Id | Found | Outcome |
|---|---|---|
| FR1 | An ordinary array initializer (`new[] { 1, 2, 3, 4 }`) was refused: Roslyn stores its data in `<PrivateImplementationDetails>.__StaticArrayInitTypeSize=16`, a nested struct with explicit layout and no fields | Fixed in the runner: exactly that shape is allowed (nested in `<PrivateImplementationDetails>`, sealed, extends `ValueType`, no fields, no methods); field layout stays refused everywhere. Fresh review: approve with changes |
| FR2 | That review found `RuntimeHelpers.Box`, `GetUninitializedObject` and `AllocateTypeAssociatedMemory` reachable from safe C# (P2) | Fixed: all three refused by name; a fixture calling `Box` is refused in the VM. The fresh review of that fix asked for changes (FR6) |
| FR6 | `dynamic` and expression trees call a member by a string name, so the member rules never see it: on the previous runner a test that called `Box` through `dynamic` passed (P2) | Fixed: the dynamic binder, call sites, `System.Dynamic` and `System.Linq.Expressions` are refused, with `FormatterServices` and `GC.AllocateUninitializedArray`; the same two fixtures are refused now. The fresh review of that fix found two more routes (FR7) |
| FR7 | Visual Basic late binding (`Interaction.CallByName`) and XSLT extension objects also call members by name; both fixtures passed on the previous runner (P2) | Fixed structurally instead of one more name: a repository assembly may reference only an allow-list of assemblies (the runtime's core, collections, LINQ, console, threading, regular expressions, `System.Data.Common`, and the reviewed Sqlite, MSTest and MTP assemblies). Visual Basic, XML, `dynamic`, expression trees and every other assembly are refused whole; the accepting controls and `check all` stay green. The fresh review of that change found MSTest's own by-name invoker (FR8) |
| FR8 | `[DynamicData("Exit", typeof(Environment), ...)]` makes MSTest call `Environment.Exit(0)` before any test runs, and the check came back green with no output; a test filter could drop chosen tests (P2) | Fixed twice over: those MSTest types are refused, and a .NET pass now also needs MTP's own summary with the exact test count, all succeeded (as for JUnit). With the ban removed in a lead-only copy, the summary check alone fails the same fixture. Last fresh review (D33): **approve**, no boundary issue |
| FR3 | sqlite-jdbc is the named module `org.xerial.sqlitejdbc` and requires `java.sql.rowset`, so no Java test could start | Owner ruling D32; done at P10 prep with a fresh review |
| FR4 | A Java test in the same package as its module is a split package on the class path, and javac refuses it | P10 layout: tests in their own package (or a reviewed change to the runner) |
| FR5 | Three drafted fixtures did not compile (a span across `await`, an MSTest analyzer rule) | Fixed in the fixtures |
| FR9 | P9-2's outbox stores JSON, and `System.Text.Json` was not on the assembly allow-list | Runner r8 adds it (D36). Host: scan fixtures 75/75, smoke suite passed; VM runner hash equal to the host's; verify-live 57/57 (2026-11-29). A direct `SqliteConnection.Dispose()` binds to `System.ComponentModel.Primitives`, which stays refused: Commons disposes through `IDisposable` |

Results with the fixed runner: the .NET accepting control passes, and all 22 .NET refusing fixtures (the 14
drafted ones and eight new ones) are refused by the scan before any test runs, with the repository gate removed.
All 6 Java refusing tests are refused by the class scan, and planted JUnit configuration is refused before
javac. R1 and R15 pass. R29, R35 and R36 are refused, each with its own reason. The JVM flags block 4 of 4
attempts with either module set. Not yet run: the Java accepting and loading probes (wait for FR3), and the
R1, R15, R29, R35 and R36 controls against the older runners in the VM (the host smoke tests cover those).

After the last round, under D33, one finding was applied without another round because it only narrows:
MSTest's `ExecutableCondition`, which starts an executable, is refused like `DynamicData` (a VM fixture is
refused). The rest are follow-ups below.

## Follow-ups

Accepted under the scope decision, not built. None of them blocks use of the stages for best-effort results.

- R14: a root-only updater for the required-apps floors.
- R22: a pinned Java launcher whose exit code is the verdict. It needs its own fresh review.
- R23 to R28: pidfd kill, more refusals, count asymmetry, docstring and floor check, package hashes, real-compiler fixtures.
- R31 and R33: one more user-import flag, and the scratch metric.
- R30's last part: the comment inside the pinned `.editorconfig`.
- Review 6's optional P3: pass an `onerror` to `os.walk` so an unlistable directory is refused instead of skipped. (Its other two P3s, the `\Z` anchors and a Java directory smoke case, were applied before the install.)
- First run, result only (D33): test code can overwrite the build output before it loads, because the test
  process runs as the user that owns it (no fix within one user; the lead's read and CI are the controls); a
  fake summary printed after a run with a skipped test; `AppContext.SetSwitch`/`SetData` and
  `DbProviderFactories.RegisterFactory`; one allow-list for both assemblies (the production assembly may
  reference MSTest); host fixtures for the allow-list and the test-framework bans; refuse a second summary
  header; a clear message when the floor exceeds the exact count. The allow-list may need `System.Text.Json`,
  `System.Text.Encoding.Extensions` or `System.ObjectModel` for the port; it fails closed until then.
- Honest dotfiles (`.gitignore`, `.gitkeep`): the allow-list refuses them, so the owner ruled that a `.gitignore` in an app tree is a pinned build file (D31).

## What ran

The tests and fixtures ran on the host and executed nothing downloaded. The install, the verifier and the unit probe ran in the worker VM.

- Smoke test of the check runner: 41 of 41 (27 after round 2, 29, 32, 37, then 41).
- Scan fixtures: 75 of 75 behave as expected, each rule with a refusing fixture and an accepting control.
- Real-bytes parse: 2,099 real class files and 421 real managed assemblies, 0 parse errors.
- Install checks: 40 of 40 hash checks.
- Guest verifier, live: 57 of 57.
- Unit probe: 4 of 4, on a throwaway branch. There is no negative control for that probe.
- Negative controls: each P1 fix was shown to fail on the previous runner (R29, R35, R36). The first-run VM controls ran on 2026-11-29 (see First run).

Not verified: several attack chains are inference from tool sources (for example the compiler response-file route behind R35 and R36). The first-run controls prove or disprove them. A VM pass for Java stays best-effort until R22 lands.
