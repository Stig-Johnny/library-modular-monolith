---
title: Code standards
status: updated by hand, 2026-11-30 (V-1 adds each rule's kind and id, D52; J07-4 adds the C# test rule; 2026-11-27, owner: "It is important that we generate quality code")
---

# Code standards

Every change is held to these, whoever wrote it. The gates enforce what a tool can check; every
fresh review checks the rest with this page as its checklist, and a finding against it is a
should-fix, not a matter of taste.

## What the gates check

Each rule is `design` (good design or trustworthy evidence for any team) or `worker` (a guard rail for
the DeepSeek worker, D19, with the finding that motivated it); a rule that keeps the evidence or the
sandbox honest is always `design` (D52). The register is `tools/verify/rules.ts`, with each rule's
summary and motivation; `node tools/verify/all.ts --without worker` leaves out only the `worker` rows.

| Rule | Gate | Kind | Rule ids |
|---|---|---|---|
| The container diagram identifies each shipped app and its entry-point file | G1 | design | `G1-container` |
| Imports follow the module, component and layer diagrams; every file sits in the source layout; no import cycle | G1, G2 | design | `G1-source-layout`, `G1-module-edge`, `G1-past-face`, `G1-component-edge`, `G1-cycle`, `G2-own-face`, `G2-layer-edge` |
| The import scanner fails closed (what it cannot read, packages, dynamic loading, regex literals); manifests and database factories are imported only where the design says | G1, G2, G4 | design | `G1-scan`, `G2-scan`, `G4-scan`, `G1-loading`, `G1-manifest-import`, `G1-database-import` |
| Built-ins only where [layers](architecture/layers.md) allows them (`node:fs` only in `main.ts`, D46) | G2 | design | `G2-builtin` |
| Events and SQL follow the event and data diagrams; SQL goes through its module's capability | G3, G4 | design | `G3-module-missing`, `G3-manifest-shape`, `G3-manifest-component`, `G3-event-edge`, `G3-publisher-owner`, `G4-sql-tag`, `G4-factory-call`, `G4-sql-unreadable`, `G4-table-owner` |
| Code type-checks under `tsc --strict` with `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noUnusedLocals` and `noUnusedParameters` | G7 (type check built, runs in every `check all`) | design | none: tsc runs as a whole step, outside `all.ts` |
| Before `npm ci`, only the reviewed typescript 6.0.3 tarball can be installed: `package.json` and `package-lock.json` hold nothing else, and there is no `.npmrc`, `npm-shrinkwrap.json`, `yarn.lock` or `pnpm-lock.yaml` (TypeScript review 6.15, D53) | G7 (`tools/verify/lockfile.ts`, before the install) | design | `G7-reviewed-install` |
| No copy-pasted code of 60 or more normalised tokens; each exception names its one clone, with an owner, a reason and an expiry | G6 | design | `G6-scan`, `G6-clone`, `G6-exception` |
| A cast (`as`) in `src/` has a one-line reason above it | G8 | worker | `G8-cast-reason` |
| An export is imported by another `src/` file (a face's from outside its directory; tests do not count) | G8 | worker | `G8-unused-export` |
| No assertion other than `assert.fail` inside an `if` in a test | G8 | worker | `G8-assert-in-if` |
| No test imports main.ts's flow log writer, a `node:fs` writer (the test support may make and remove its log directory), or any built-in, package or file outside the few it needs to read (the recorder, not the test, writes the evidence); G8 reads every file it checks | G8 | design | `G8-flow-log-writer`, `G8-test-reads-only`, `G8-scan` |
| A C# test only reads files: `File`, `Path` and `Directory` only as `File.ReadAllText`, `File.Exists`, `Path.Combine` and `Path.GetTempPath` (the test support also makes and removes its log directory); no other file type, process, environment, reflection, P/Invoke, or `System` or `Microsoft` name outside the allowed namespaces (D50); in `src`, only `Library/Main.cs` names `File`, `Directory` and `Path` | C# test rule (`tools/verify/dotnet-tests.ts`), C# G2 (`dotnet-extract.ts`) | design | `CS-test-reads-only`, `CS-file-types` |
| The C# app follows the same diagrams (modules, components, events, data, layers, built-ins), and its files, manifests, factories and table list are ones the extractor can read | C# extractor (`dotnet-extract.ts`) | design | `CS-layout`, `CS-unknown-name`, `CS-module-edge`, `CS-component-edge`, `CS-event-edge`, `CS-publisher-owner`, `CS-data-edge`, `CS-layer-edge`, `CS-builtin`, `CS-refused-form`, `CS-factory-sql`, `CS-manifest-literal`, `CS-table-list` |
| Every Node test has a C# test of the same name, outside the named exceptions | parity (`test-parity.ts`) | design | `PARITY-unreadable`, `PARITY-missing`, `PARITY-exception` |
| `apps/dotnet` holds only pinned, reviewed build files, C# and Markdown; no build file above it | .NET build files (`dotnet-build-files.ts`) | design | `NET-ancestor`, `NET-tree`, `NET-pin`, `NET-project`, `NET-lock` |
| Strict C# (D30) and the C# placement rules: nothing the VM's assembly scan refuses (unsafe memory, collection expressions, params spans), no SQLite extension, no code the gates could misread, internals only to the tests, no deferred work, no reflection, SQL only through the capability | .NET build files (`dotnet-build-files.ts`) | design | `CS-unsafe`, `CS-collection-expressions`, `CS-params-span`, `CS-sqlite-extension`, `CS-unreadable-code`, `CS-internals`, `CS-synchronous`, `CS-reflection`, `CS-sql-placement` |

<!-- generated:docs-rules -->
| Rule | Gate | Kind | Rule ids |
|---|---|---|---|
| Every Markdown page under docs/ has non-empty title and status front matter | DOCS | design | `DOCS-frontmatter` |
| Relative Markdown links in docs/ and the root README resolve to repository paths and Markdown anchors | DOCS | design | `DOCS-links` |
| Decision records have unique IDs and reciprocal supersession references, with a matching status on superseded ADRs | DOCS | design | `DOCS-decisions` |
| Generated Markdown blocks match the current output of their named generators | DOCS | design | `DOCS-generated` |
| Markdown prose uses symbols or headings to refer to repository source | DOCS | design | `DOCS-line-numbers` |
| Hand-maintained review metadata has an owner and valid review dates in order. Overdue pages are report-only | DOCS | design | `DOCS-freshness` |
| Every fenced diagram has a code gate or an illustrative marker with valid review metadata. Overdue reviews are report-only | DOCS | design | `DOCS-diagrams` |
<!-- /generated:docs-rules -->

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
