---
title: Code standards
status: updated by hand, 2026-11-30 (J07-4 adds the C# test rule; 2026-11-27, owner: "It is important that we generate quality code")
---

# Code standards

Every change is held to these, whoever wrote it. The gates enforce what a tool can check; every
fresh review checks the rest with this page as its checklist, and a finding against it is a
should-fix, not a matter of taste.

## What the gates check

| Rule | Gate |
|---|---|
| Imports follow the module, component and layer diagrams | G1, G2 |
| Events and SQL follow the event and data diagrams | G3, G4 |
| Code type-checks under `tsc --strict` with `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noUnusedLocals` and `noUnusedParameters` | G7 (type check built, runs in every `check all`) |
| No copy-pasted code of 60 or more normalised tokens; each exception names its one clone, with an owner, a reason and an expiry | G6 |
| A cast (`as`) has a one-line reason above it; an export is imported by another `src/` file (a face's from outside its directory; tests do not count); no assertion other than `assert.fail` inside an `if` in a test; no test imports main.ts's flow log writer, a `node:fs` writer (the test support may make and remove its log directory), or any built-in, package or file outside the few it needs to read (the recorder, not the test, writes the evidence) | G8 |
| A C# test only reads files: `File`, `Path` and `Directory` only as `File.ReadAllText`, `File.Exists`, `Path.Combine` and `Path.GetTempPath` (the test support also makes and removes its log directory); no other file type, process, environment, reflection, P/Invoke, or `System` or `Microsoft` name outside the allowed namespaces (D50); in `src`, only `Library/Main.cs` names `File`, `Directory` and `Path` | C# test rule (`tools/verify/dotnet-tests.ts`), C# G2 (`dotnet-extract.ts`) |

## What every review checks

**One concept, one home.**
- A shared type or helper (`Result`, an error, an event constructor) lives once, in `commons` or
  in the component that owns it. A second copy is a finding even when it is short.
- The same validation written twice (two "trim and require non-empty" functions) becomes one
  function with a parameter.

**Types carry the rules.**
- A value that has been validated has its own type: `Isbn`, `BookId` and `PatronId` are branded,
  so an unchecked `string` does not type-check where one is expected. Constructors that validate
  are the only way to make one.
- No `any`, and no `as` except at a boundary the code cannot see past (the database driver's
  rows, a parsed JSON payload), each with a one-line reason.
- Rejections are values in a union the caller must handle, not thrown strings.

**Nothing speculative.**
- No option, parameter, interface or layer that nothing uses yet. Code for a later phase arrives
  with that phase.
- No defensive check for a case the types already rule out.
- No dead code, commented-out code or unused export.

**Plain, small, named from the domain.**
- Names come from the domain and the diagrams (patron, hold, book on hold), never from the
  implementation (`data`, `item`, `handleThing`, `Manager`, `Helper`, `Util`).
- A function does one thing and fits on a screen. A file holds one idea.
- Comments say why, never what: no comment that restates the next line, no narration of the
  change ("now we...", "updated to..."). A rule's source is cited where it is not obvious
  (`F2`, `S18`, a review finding).
- Formatting is consistent with the file around it: one import per source file, no needless type
  arguments, no blank-line noise.

**Tests that can fail.**
- Every test names the rule or scenario it pins (`S18`, `F2`) and would fail if that rule were
  removed. A fix comes with a negative control: the old code fails the new test.
- Tests read as specifications: arrange, act, assert, with domain names, no shared mutable state
  between tests.

## How it is applied

The worker's brief links this page. The lead reads every line of a worker patch before it is
reviewed, and the fresh reviewer gets this page with the diff. Findings and their fixes are in the
job's review record under [reviews](reviews/README.md).

Because this repo also tests whether rules can make a low-cost model write good code (D19):

- **A finding is fixed at its cause.** Each one names what should have prevented it: a gate (then
  the gate gets the rule), the brief (then the brief template changes), or this page (then it gets
  the rule). The worker fixes its own code in a follow-up job; the lead writes code only for gates,
  security fixes and tests written first.
- **First-pass quality is measured**: findings per 100 changed lines in the worker's first patch,
  and the lines the lead wrote, per job.
