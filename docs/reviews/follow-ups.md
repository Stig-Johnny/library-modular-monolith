---
title: Open review follow-ups
status: updated by hand 2026-12-02 by the lead (Claude), at the handover to Codex; gathered from the pull request bodies of #127 to #149
owner: lead
checked_on: 2026-12-02
review_by: 2027-01-01
---

# Open review follow-ups

Low-severity (P3) findings that reviews raised and the lead moved to follow-ups without a further review
round (the rule since 2026-11-27). Until now they lived only in each pull request's body; this page is
their one list. Each row says where it came from and its state at the handover: **open** (still true
where it was checked, or not re-checked), **done** (fixed later, where named), or **gone** (the code it
was about was removed). Fix one, then mark it done with the pull request that fixed it.

## C# rules and the flow recorder (J07-4, #127)

| # | Finding | State |
|---|---|---|
| 127-R1 | The rule for C# Commons, the factories and `TestAccess` refuses named file and network types only: `XmlWriter`, `Process`, `Tar`/`ZipFile` and `DataSet.WriteXml` get past it in CI (the VM's assembly allow-list refuses `System.Xml`, `Process` and `Compression`). Fix: the namespace allow-list the other src files use | open |
| 127-R2 | The C# test rule should also refuse network types (Node's twin refuses `node:http` and `node:net`) | open |
| 127-R3 | CI's `git status` proof does not show ignored files and shows an untracked folder as one line | open (harmless today) |
| 127-R4 | In the VM, the dotnet test stage can reach the Node logs in the shared directory (since r9) | open |
| 127-F3 | A test could append to `$GITHUB_ENV` to influence the later Flows step (needs a writer the rules refuse) | open |
| 127-F4 | Microsoft.Data.Sqlite in tests can write SQLite-format files only, which the comparer refuses on the first log record | open (noted, no fix planned) |
| 127-N1 | The comment above `SwitchingFlowRecorder` cites `flow-recorder.ts`; the Node twin is `main.ts` | open |

## Secret scan (V-5, #134)

| # | Finding | State |
|---|---|---|
| 134-1 | The opening comment in `scripts/ci/secret-scan.sh` says "controls A-E"; it should say A to F2. The script is hash-pinned in `ci.yml`, so the pin changes with it | open (checked) |
| 134-2 | Optional: `--log-opts="--text --no-textconv <range>"` | open |
| 134-3 | `--text` can raise false positives on binary files (fails closed) | open (noted) |
| 134-4 | Section 5 of `docs/security/gitleaks-review.md` shows the pre-fix step; point to the shipped files | open |
| 134-5 | Run the negative controls on the pinned linux binary, not only the Homebrew build | open |
| 134-6 | Read the first push run on `main` after the merge | done (plan row V-5) |

## Rule register (V-1, #135)

| # | Finding | State |
|---|---|---|
| 135-1 | Only `G8-test-reads-only` is pinned as `design` by a test; tie each kind to its gate or motivation so retagging an evidence rule to `worker` fails a test | open |
| 135-2 | Test the register's gate column against the file that emits the rule | open |
| 135-3 | A test driving `runDotnet` and the command line with `--without worker` | open |
| 135-4 | A bad argument prints a stack trace (it still exits non-zero) | open |
| 135-5 | One line in `code-standards.md`: `--without worker` also lifts `G8-assert-in-if` | open |

## Generated-file stamps (V-3, #136)

| # | Finding | State |
|---|---|---|
| 136-1 | V-3 and A-2 rows should name the input-hash stamp | done (plan rows V-3 and A-2) |
| 136-2 | A 40-character uppercase id reads as "no full commit id was given" (git never prints uppercase) | open (cosmetic) |
| 136-3 | `engineering-approach.md` does not mention the generator version | open |
| 136-4 | Style: import order in `extract.ts`, a long README line, a test name breaking the A-F lettering | open |

## The reviewed TypeScript install (#141)

| # | Finding | State |
|---|---|---|
| 141-1 | Check the files in npm's working directory (or assert `lockfile.ts`'s realpath), not next to the script's resolved path | open |
| 141-2 | A post-install check that `node_modules` holds only `typescript` | open |
| 141-3 | Refuse a committed `node_modules` | open |
| 141-4 | `present()` should treat only `ENOENT` as absent | open |
| 141-5 | Tests for a symlink, a dangling symlink and a directory | open |
| 141-6 | Wording: npm does not read `pnpm-lock.yaml`; the `ci.yml` comment names only `.npmrc` | open |
| 141-7 | Addendum: stale `ci.yml` line numbers in 6.13; 6.12's "all of ci.yml" (one `node -e` loads no TypeScript); tests for more `package.json` keys | open |

## The parser switch (V-6, #142 to #147)

| # | Finding | State |
|---|---|---|
| 142-1 | Fail on any `createRequire(` and on `node_modules/typescript` outside `source.ts` and `lockfile(.test).ts`; a renamed `createRequire` or a concatenated specifier evades the scan | open |
| 142-2 | A `{ ...ts }` spread passes both scans unless it is exported | open |
| 142-3 | Gates take node types from `source.ts` | done (#146, #147: `scanned.ts`) |
| 142-4 | Round 1 lows: `.length === 0` for the diagnostics check; a planted `lib/package.json` would decide the module format (fails closed); the gap between hash and load (CI and r11 cover it); record negative controls for the version guard and the canary | open |
| 142-5 | Scan for the banned services node methods | done (#143) |
| 143-1 | A test pinning the scanner methods to addendum 6.11's list | open (not re-checked) |
| 143-2 | `NODE_METHODS` misses destructuring and `update` | open |
| 143-3 | Re-check `1..toString.constructor` (accepted finding J03 S-3) on the parser path | open |
| 143-4 | Equivalence-test gaps (G8 and parity outputs, DIVERGENCES rows, the inline-source count) | gone (the equivalence test was retired in #147) |
| 145-1 | A decorated import or export declaration could hide a reference from the tree reader | done (#146) |
| 145-2 | #144's `require` half: change `refsOf`'s dot rule | done (#146) |
| 145-3 | A duplicated orphan doc comment above `TRANSACTION_CONTROLS` in `g4-data.ts` | open (checked) |
| 145-4 | The gate-level negative control also asserts `gateDifferences(blind)` is non-empty | done (#146), then gone (#147) |
| 146-1 | `typeof import('./db.ts').prepare` (`.exec`, `.sql`) no longer trips G4 | done: accepted, a type position with no runtime path to SQL; the README names it (#149) |
| 146-2 | [Source layout](../verification/source-rules.md#source-layout-what-g1-and-g2-read) overclaims "every `import` token" and "`require(` fails wherever it is written" | open (checked) |
| 146-3 | The legacy-import test and `GATE_DIVERGENCES` | gone (#147) |
| 147-1 to 147-4 | Plan and README wording, the `readManifest` comment | done (#149) |

## V-7 Step 2 (#159)

| # | Finding | State |
|---|---|---|
| 159-1 | If a diagram permits an incoming import to the composition root, G1 refuses the import past a face but names the kernel's face in its diagnostic. Check the wording on a renamed project when migrating diagnostics. | Addressed in #163. A shared module face basename keeps the original diagnostic. With differing faces, G1 identifies the composition entry itself. |

## V-7 Step 3 (#161)

| # | Finding | State |
|---|---|---|
| 161-1 | The configured build gate enforces its protected dotfiles but names Library’s `.editorconfig` and `.gitignore` in a refusal. Derive the message from the configured pins when migrating diagnostics. | Addressed in #163. The configured build gate lists the protected dotfiles for that repository, including their paths, and also covers an empty list. |

## V-7 Step 5 (#166)

| # | Finding | State |
|---|---|---|
| 166-1 | The production dependency check allows `readFileSync` by name. Calls reachable from the app test facades use read-only forms, and the verifier’s ambient declarations accept only a path and an optional `'utf8'` encoding. If those declarations gain an options object, consider checking its `flag` argument for write access. | open |

## V-7 Step 6 (#167)

| # | Finding | State |
|---|---|---|
| 167-1 | The existing model renderer infers event-node shape from an uppercase initial. A diagram can declare a lowercase event explicitly. Preserve that shape in generated Markdown and cover both initial cases when revising model output. | open |
