---
title: "Review findings: protected .NET build files and the build-file gate"
description: "Two fresh security reviews of PR #51: the lead's apps/dotnet build files and tools/verify/dotnet-build-files.ts. Verdicts, findings and what happened to each."
type: review-record
audience: owner, reviewers, anyone changing the .NET build
updated: 2026-11-29 (by hand, by the lead)
---
# Review findings: protected .NET build files and the build-file gate

PR #51 (closes #50, step 5 of #45). The lead wrote every line; no worker job. Each reviewer was a fresh Claude
Opus 5.5 (`claude-opus-5-5`), read-only, given the diff and the earlier findings, and ran nothing from the
repository.

## Verdicts

| Round | Looked at | Verdict | Blocking |
|---|---|---|---|
| 1 | the whole diff, after the first green run in the worker VM | approve with changes | none (P2: F1, F2) |
| 2 | the fixes for F1 to F4 and F9 | approve with changes | none (P3 only) |

## Findings

| Id | Sev | Finding | Outcome |
|---|---|---|---|
| F1 | P2 | A `Directory.Packages.props` or `.globalconfig` above `apps/dotnet` would reach a CI build, which has no VM command line to stop it | Fixed: the pinned `Directory.Build.props` turns both searches off (round 2 confirmed it in the SDK 10.0.404 props and targets), and the gate refuses build files in the repository root and `apps/`. Negative control: a root `Directory.Packages.props` is refused |
| F2 | P2 | The lock files' content hashes were not checked independently, and the NuGet review said they equal the registry's SHA-512 | Fixed: the lead derived the 15 hashes from the feed files with a script of their own; they equal NuGet's; the gate checks every lock entry against them; the review is amended (§2) |
| F3 | P3 | Three ways a literal could hide the rest of a file from the C# rules | Two fixed (a string right after a keyword; a verbatim string of quotes). The third, a nested literal in an interpolation hole, is follow-up N1 |
| F4 | P3 | An escaped name (`MemoryMarshal`) is not matched | Fixed: a backslash outside literals is refused |
| F5 | P3 | `params List<T>`, a qualified `params System.ReadOnlySpan`, a collection after `{`, `string.Format` and `Console.WriteLine` not named | Follow-up |
| F6 | P3 | The gate is quadratic on hostile input | Follow-up (it fails closed) |
| F7 | P3 | `&#36;(` gets past the expansion check | Follow-up (pinned files only) |
| F8 | P3 | One message reads as a fact, not a rule | Follow-up |
| F9 | P3 | `docs/worker.md` and the pin tool did not yet name the build files and D31 | Fixed |
| F10 | P3 | What the CI .NET job must add: the working directory, the full command line, a fresh home and feed, the native library hash, the gate from the base commit, the check required by name | Checklist for #45 step 4, with N7's root `*.sln`, `*.proj` and `.config/dotnet-tools.json` |
| F11 | P3 | "Production project" against the review's "tests only" | Follow-up: wording, and a re-review before anything is published |
| F12 | P3 | A symlinked `apps/dotnet`, leftover test directories, a directory named like a build file | Follow-up |
| N1 | P3 | A nested literal in an interpolation hole (F3's third case) | Follow-up |
| N2 | P3 | The F2 method was not written down | Fixed: the method is in the review amendment |
| N3 | P3 | Unicode formatting characters inside a name | Follow-up |
| N4 | P3 | `/*` or `"` in disabled `#if` text | Follow-up |
| N5 | P3 | A symlinked `apps` or `apps/dotnet` moves the real ancestors | Follow-up, with F12 |
| N6 | P3 | The review conditions said "exactly the 9 / 6"; the gate checks membership and the lock pin fixes the set | Fixed: wording |
| N7 | P3 | Small items: the `Project` entry skip, the backslash message for `#region`, a missing `apps/` | Follow-up |

Every D30 follow-up is also refused by the VM's scan of the built assembly, which stays the hard control (D28).
