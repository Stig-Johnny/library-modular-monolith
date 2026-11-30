# Addendum to `docs/security/typescript-review.md`: the V-6 parser API (typescript 6.0.3)

**Verdict: APPROVE-WITH-CONDITIONS.** The extra calls V-6 needs are pure functions on in-memory text.
From the gate's entry points, no fs, network, process, environment, timer, `require` or
code-from-string path is reachable. Loading `lib/typescript.js` writes nothing, patches no global and
needs no code generation from strings. The pin, the parse-diagnostics read and the lockfile gap each
need the conditions below. The owner decides; this is a recommendation.

Written 2026-11-30T16:57Z by a fresh Claude reviewer (Opus 5.5, `claude-opus-5-5`) for plan row V-6
(D52). Repository read at `main` = `1b20173ca1324aa530fe291432111adc487b6602`. Design read in full (it lands with V-6 step 1):
the V-6 design.

## New conditions (append to §6 as 6.11 onward)

11. **Parser API (6.0.3; extends 6.5).** The gate may call only these, from `lib/typescript.js`, on
    text it read itself:
    - `ts.createSourceFile(fileName, text, { languageVersion: ScriptTarget.Latest, jsDocParsingMode: JSDocParsingMode.ParseNone }, true, ScriptKind.TS)`.
      Pass no `impliedNodeFormat` and no `setExternalModuleIndicator`. `fileName` must not end in
      `.d.ts`, `.d.mts` or `.d.cts`: the parser keys ambient context on the name (`:33487`).
    - `ts.preProcessFile` (already approved).
    - `ts.createScanner(ScriptTarget.Latest, true, LanguageVariant.Standard, text, onError)`, and only
      these methods of the object it returns (`:12133-12186`): `scan`, `reScanSlashToken`,
      `reScanTemplateToken`, `getToken`, `getTokenStart`, `getTokenEnd`, `getTokenText`,
      `getTokenValue`, `getTokenFlags`, `isUnterminated`, `hasPrecedingLineBreak`, `setText`,
      `setOnError`, `resetTokenState`, plus `lookAhead`/`tryScan` with the gate's own callbacks.
    - The **function** `ts.forEachChild(node, cb, cbNodes?)`, not the node method of the same name.
    - The function `ts.getLineAndCharacterOfPosition(sourceFile, pos)`.
    - The `is*` node tests defined in `src/compiler/factory/nodeTests.ts` (`:30735-31417`). Every
      one of them is a pure `node.kind` comparison. A guard from anywhere else needs a line here first.
    - The enum objects `SyntaxKind`, `ScriptTarget`, `ScriptKind`, `JSDocParsingMode`, `NodeFlags`,
      `LanguageVariant` and `TokenFlags`, and the string `ts.version`.
    - Plain property reads on nodes, and `sourceFile.parseDiagnostics` under 6.14.

    **Still not allowed:** the services node methods (`getText`, `getStart`, `getChildren`,
    `getSourceFile`, `node.forEachChild`, `update`), `ts.sys`, `ts.server`, `ts.performance`,
    `ts.tracing`/`startTracing`, `Debug.enableDebugInfo`, `setLocalizedDiagnosticMessages` /
    `validateLocaleAndSetLanguage`, `createProgram`, any host, `transpile*`, `parseCommandLine` /
    `parseJsonConfigFileContent` / `readConfigFile`, `resolveModuleName` and `createLanguageService`.
    A unit test fails if the importing module uses a `ts.<name>` outside this list.
12. **Loading.** Exactly one module in `tools/verify` imports
    `../../node_modules/typescript/lib/typescript.js` by explicit relative path. Never the bare name
    `typescript`, `createRequire` or `require`. Only gate code and gate tests import that module.
    Every `node` process that loads it runs with `--disallow-code-generation-from-strings`, as all
    of `ci.yml` and `package.json` already do. No `NODE_OPTIONS`, `--import` or `--require` in those
    steps.
13. **Hash pin before every load.**
    - **CI.** Add `lib/typescript.js` to the existing step at `ci.yml:85-90` (exact line in F3). That
      step runs after `npm ci` and before both "Gates" (`:92`) and "Tests" (`:105`), which will load it.
    - **VM.** Runner r11 refuses the gates and tests stages unless the file Node will actually load
      (its realpath, root-owned and read-only) has the same SHA-256. Step 1 must not merge before r11
      is installed.
    - **Other runs (for example a local `npm test`).** These fall outside condition 9 now that the
      tests load the package. Either the loader checks the SHA-256 of the file in-process and then
      loads it with `await import(...)`, or the docs state that the gates and tests run only in CI
      and the VM. The in-process check is recommended: about 9 MB hashed per process, with no new
      dependency.
14. **Parse diagnostics fail closed.**
    - Read `parseDiagnostics` through one cast. Anything but an array is "cannot analyse file". A
      non-empty array is "cannot analyse file" at the line of the first entry's `start`, or at line
      1 when `start` is not a number.
    - At load, a canary checks the field once. `createSourceFile` on `import {` must return a
      non-empty array, and on `export {};\n` an empty one. Otherwise loading throws.
    - Keep the `ts.version === '6.0.3'` guard.
    - Any exception thrown inside the typescript module (an internal `Debug.assert`, a `RangeError`
      on deep nesting) fails that gate. It is never caught and skipped.
15. **Lockfile check (closes the gap in 6.1; F5).**
    - Before `npm ci`, a check written in plain Node with no package fails unless all of this holds:
      - `package-lock.json` has `lockfileVersion` 3 and `packages` keys exactly `""` and
        `node_modules/typescript`.
      - The root entry's `devDependencies` is exactly `{ "typescript": "6.0.3" }`. It has no
        `dependencies`, `optionalDependencies`, `peerDependencies`, `bundleDependencies` or
        `workspaces`.
      - The typescript entry has `version` 6.0.3, the reviewed `integrity`, `resolved` exactly
        `https://registry.npmjs.org/typescript/-/typescript-6.0.3.tgz` and `dev: true`. It has no
        `link`, `inBundle`, `hasInstallScript`, `dependencies`, `optionalDependencies` or
        `peerDependencies`.
      - `package.json` has the same `devDependencies` and none of `dependencies`,
        `optionalDependencies`, `peerDependencies`, `bundleDependencies`, `overrides` or
        `workspaces`.
      - The repository has no `.npmrc`, `npm-shrinkwrap.json` (npm prefers it to `package-lock.json`),
        `yarn.lock` or `pnpm-lock.yaml`, checked with `lstat` (the lockfile check's review, P1-1).
    - Interim, until `tools/verify/lockfile.ts` exists: a `sha256sum --check` pin of
      `package-lock.json` in the same step, before `npm ci`, is acceptable.
    - Bring `npm ci` in line with 6.2: `--ignore-scripts --no-audit --no-fund`.
16. **Re-review if** the gate needs a call outside 6.11, `parseDiagnostics` stops passing the canary,
    or the loader moves off the explicit path.

## Findings

### F1. Each needed call, as the gate would make it (`lib/typescript.js`)

**Method.**
- The tarball was fetched into a new empty directory, verified (F3) and extracted. It was read with
  `grep`, `sed`, `awk` and a Perl reachability script kept outside the extraction. Nothing from the
  package was run.
- The script splits the bundle into its top-level units (functions, `var`s and namespace blocks). It
  links two units whenever one names the other, with string literals, comments and `.member` accesses
  removed. This over-approximates calls.
- The script started from `createSourceFile`, `createScanner`, `forEachChild`,
  `getLineAndCharacterOfPosition`, the six enums, `version` and all 227 `is*` functions in
  `nodeTests.ts`. It reached 647 units. Among them:
  - none of `sys` (`:8269`), `getNodeSystem`, `tracingEnabled`/`startTracing` (`:5259`, `:5522`),
    `enable` (`:5232`), `createCompilerHostWorker` (`:126821`), `getDefaultLibFilePath` (`:154819`),
    `parseCommandLineWorker` (`:42438`), `base64decode` or `setLocalizedDiagnosticMessages`;
  - no `require(`, `process.`, `_fs`/`_os`/`_path`/`_crypto`, `setTimeout`/`setInterval`/
    `setImmediate`, `Buffer`, `fetch`, `import(`, `eval` or `Function(`. The exceptions are the
    load-time performance probe (`tryGetPerformance` `:5086-5105`, `require("perf_hooks")` `:5089`)
    and `timestamp` (`:5129`). Both are already run at load (F2).
- The services node classes that the parser instantiates after load (`NodeObject` `:152478`,
  `TokenOrIdentifierObject` `:152624`, `SourceFileObject` `:152986`, through
  `getServicesObjectAllocator` `:153148`) have constructors that only assign fields.

| Call | Path the gate takes | I/O, env, timers, `require`, code-gen |
|---|---|---|
| `createSourceFile` `:33121-33172` | `tracing?.push` (undefined unless `startTracing`); `mark`/`measure` (no-ops: `enabled` is false, `:5177`, `:5183-5201`); `Parser.parseSourceFile` `:33297` → `initializeState` `:33428` (allocators, shared scanner) → `parseSourceFileWorker` `:33486-33509` (`processCommentPragmas`: regexes over comments, the one `new RegExp` at `:40596` built from fixed pragma-table names, not from source text; `fixupParentReferences` when `setParentNodes`) | **None.** `///<reference>` pragmas only fill fields, and no host is consulted |
| `createScanner` `:12120-12186` and its methods; `reScanSlashToken` `:13325`, `reScanTemplateToken` `:14303` | Closures over the given string. The only extra is a debug getter on the scanner object when `Debug.isDebugging` (`:12187-12193`) | **None** |
| `forEachChild` `:33067-33073` | `forEachChildTable[node.kind]`, calling the gate's own callbacks | **None** |
| `getLineAndCharacterOfPosition` `:11737` | `getLineStarts` `:11709` caches `lineMap` on the `SourceFile`; binary search `:11719` | **None** |
| `is*` in `nodeTests.ts` `:30735-31417` | Each is `node.kind === N`, or two such tests (`isModuleExportName`) | **None** |
| Enums (`SyntaxKind` `:5526`, `NodeFlags` `:5925`, `ScriptKind` `:6770`, `ScriptTarget` `:6781`, `JSDocParsingMode` `:7298`), `version` `:2292` | Plain objects and a string constant | **None** |
| `parseDiagnostics` | An own data property set at `:33504` from `attachFileToDiagnostics` (`:21737`), which returns a new array of plain objects (`:21708-21736`) | **None** |

**Inference, not proof.** Mention-based reachability can miss a call made through a computed
property or a value passed in. On this path the only values passed in are the gate's string and
callbacks. The services node methods are excluded by 6.11 because nothing analysed covers them.

### F2. Loading `lib/typescript.js`: what runs at module load

The file is one CommonJS bundle. The package's `package.json` has no `"type"` field, so Node loads
the file as CommonJS. Its top-level statements were listed by filtering every column-0 statement that
is not a function, class or plain literal. What runs:

- **The module wrapper.** `var ts = {}` (`:16`) is local to the CommonJS wrapper.
  `module.exports = __toCommonJS(...)` (`:2288`) goes through the setter at `:201038`.
- **The performance probe.** `isNodeLikeSystem` (`:3773`, reads `process` and `require`) →
  `require("perf_hooks")` (`:5089`) → `timeorigin = timestamp()` (`:5178`). Nothing is recorded.
- **`sys`** (`:8269-8681`):
  - `require` of `fs`, `path`, `os` and, inside a `try`, `crypto` (`:8273-8278`). All are built-ins,
    which take precedence over `node_modules`.
  - Reads `process.platform` and `os.platform()`.
  - **One `statSync`** of the case-swapped `__filename` (`isFileSystemCaseSensitive` `:8491-8496`,
    `fileExists` `:8628`, `try`-wrapped `statSync` `:8412-8418`).
  - Reads `TSC_WATCHFILE`, `TSC_NONPOLLING_WATCHER` and `TSC_WATCHDIRECTORY` (`:8307-8309`).
  - `debugMode` reads `NODE_INSPECTOR_IPC`, `VSCODE_INSPECTOR_OPTIONS`, `process.execArgv` and
    `process.recordreplay` (`:8381`).
  - `createSystemWatchFunctions` (`:7931`) only builds maps: no watcher and no timer.
  - `patchWriteFileEnsuringDirectory` (`:8258`) wraps a function and writes nothing.
- **Polling values and assertion level.** `setCustomPollingValues` reads
  `TSC_WATCH_POLLINGINTERVAL_*`, `TSC_WATCH_POLLINGCHUNKSIZE_*` and `TSC_WATCH_UNCHANGEDPOLLTHRESHOLDS_*`
  (`:7345-7375`). `NODE_ENV=development` raises TypeScript's own assertion level (`:8683-8688`). A
  debug flag sets `Debug.isDebugging` (`:8689-8691`).
- **In-memory tables.** The diagnostic, keyword, factory and scanner tables, plus refactor and codefix
  registrations (`:147087` onward, `:155942` onward). Messages come from `getLocaleSpecificMessage`
  (`:21682`), and no locale is loaded.
- **The object allocator.** `setObjectAllocator(getServicesObjectAllocator())` (`:154823`) writes
  into TypeScript's own allocator object (`:21666-21669`).
- **The logging host.** `Debug.loggingHost` gets console wrappers (`:198771-198786`). That sets
  TypeScript's own `Debug` object. `console` itself is not patched.

What does **not** happen at load:

- **Writes.** None.
- **Child processes, sockets, listeners and timers.** No `process.on`, no `setInterval`, no
  `child_process`/`net`/`http`/`worker_threads`/`vm`.
- **Code from strings.** `new Function`, `eval(`, bare `Function(`, `.constructor(` and `WebAssembly`
  each have 0 hits.
- **Writes to built-ins.** A grep for assignments to `Array|String|Object|Function|Map|Set|Promise|
  Symbol|Error|JSON|Math|Reflect|console|process` (and their prototypes) finds only
  `Error.stackTraceLimit = 100` inside `setStackTraceLimit` (`:7314-7318`), and nothing in this file
  calls it. `source-map-support` (`:8384`) and `sys.require` (`:8403`) are uncalled at load and on
  the parse path.
- **Effect on the gate.** The environment reads only steer watch tuning, debug and assertion levels,
  and nothing sends them anywhere. With no secrets in the job, none of it matters. It would not leak
  a secret either: no network module is loaded. The worst an environment variable can do is
  `NODE_ENV=development`, which adds assertions that throw, so the gate fails closed (6.14).

**Under `--disallow-code-generation-from-strings`.**
- Nothing in the file generates code from a string.
- Node v24.x reads a CommonJS module's export names through the native `internalBinding('cjs_lexer')`
  (`lib/internal/modules/esm/translators.js:62` on `v24.x`, head `221ffa5d`), with no WASM and no
  `eval`.
- Empirically, CI already loads `lib/tsc.js` and `lib/_tsc.js`, which hold the same `sys` set-up
  (`_tsc.js:4875`), under the flag at every run (`ci.yml` "Types").

So loading should not throw. This is inferred: nothing was run here. The step 1 PR's CI and VM
runs confirm it.

**Correction to the design (§3, "With an explicit path, no `package.json` is on the load path").**
Node still reads `node_modules/typescript/package.json` to choose the module format for a `.js` file
(`lib/internal/modules/esm/get_format.js:175-191` on `v24.x`). Only `main` and `exports` are
bypassed. A changed `"type": "module"` would load the file as ESM. Its `require` probe
(`:3773`) would then turn `sys` off, and the default import would fail to link because the file
has no `export`. That fails closed. With 6.15, `package.json` is covered by the tarball's integrity
in any case.

### F3. The hash pin

Verification, in a new empty directory (the reviewer's scratch space):

| Check | Value | Matches |
|---|---|---|
| Tarball SHA-256 | `33cd0ee1beaa8c9e9d15a9da836c62ddea4c34a42d7c2d349dbc80d94165d22a` | review §2.1 |
| Tarball sha512 | `sha512-y2TvuxSZPDyQakkFRPZHKFm+KKVqIisdg9/CZwm9ftvKXLP8NRWj38/ODjNbr43SsoXqNuAisEf1GdCxqWcdBw==` | `package-lock.json:21` |
| `lib/tsc.js` | `2cffde0b8c6760dfb0b5b0382bbb7e00ba6a8b2d981b9205b256a700a481d983` | `ci.yml:88` |
| `lib/_tsc.js` | `1c59e77a54b186ec43fa7f3e0d3c4bb15ca5eb5ba43e96b1d3a267139eddd3e3` | `ci.yml:89` |
| **`lib/typescript.js`** (201,039 lines) | **`569177652966bd528c319171c7dd22860dbf72bde116cbc4f644f1d02bb12e39`** | equals the design's value |
| `lib/typescript.d.ts` (optional) | `c967e03c8dbb4770f7e2f0b71b5d13593de679a41cc2b60266c4b69f1342a263` | — |

The exact CI line goes into the `printf` list at `ci.yml:87-90`, after the `_tsc.js` line:

```
            569177652966bd528c319171c7dd22860dbf72bde116cbc4f644f1d02bb12e39 node_modules/typescript/lib/typescript.js \
```

(In `sha256sum` file form: `569177652966bd528c319171c7dd22860dbf72bde116cbc4f644f1d02bb12e39  node_modules/typescript/lib/typescript.js`.)

- **Negative control.** In the PR, run the step once with one hex digit changed, and record that
  `sha256sum --check --strict` fails.
- **`typescript.d.ts`.** It is read by `tsc` and never run. Under 6.15 the tarball's integrity
  covers it, so its pin is optional.

### F4. `parseDiagnostics`

- **Stable for a pinned 6.0.3.** The pinned file is the code.
  - It is absent from `typescript.d.ts` (0 hits), so it is internal.
  - `parseSourceFileWorker` assigns it unconditionally, always as a fresh array (`:33504`, via
    `:21737-21743`).
  - All parser and scanner errors reach it: the parser's scanner `onError` is `scanError`
    (`:33461`), and pragma errors go through `reportPragmaDiagnostic` (`:33513-33515`).
  - Speculative parses roll their entries back (`:33823-33831`).
  - JSDoc diagnostics go to the separate `jsDocDiagnostics` field. With `ParseNone`, JSDoc is not
    parsed at all.
- **What fails closed if the shape differs.** Under 6.14, a missing or non-array value refuses the
  file. The canary refuses to load if the field stops meaning "syntax error": an array that stays
  empty on `import {`, or a non-empty one on valid input. The version guard and the hash pin stop a
  silent change.
- **Limit.** An empty array means "the parser recovered nothing". It does not mean "valid
  TypeScript". Grammar errors that the checker reports (`checkGrammar*`), and the program's
  `additionalSyntacticDiagnostics` (`:128556`), are not in it. That does not weaken the gate: such
  code still parses to an AST the reader classifies, and the design's token tripwire catches any
  `import` or `from '…'` the reader did not account for. G7 covers `src`, but not the fixtures,
  which `tools/verify/tsconfig.json` excludes.

### F5. The lockfile check that was never written (condition 6.1)

- **Today.** `ci.yml:81-90` runs `npm ci --ignore-scripts`, then hash-checks two files. Nothing reads
  the lockfile first.
- **Missing flags.** `--no-audit --no-fund` are missing, against 6.2. So `npm ci` also posts the
  dependency list to the registry's audit endpoint. That is harmless in a public repo, but it
  deviates from the condition.
- **`lockfile.ts` is referenced elsewhere.** `biome-review.md:373` and `eslint-review.md:517` both
  describe extending it.

What a PR could change that `npm ci` would install today and the hash checks would not catch (from
npm's documented lockfile semantics; not tested here):

1. **A substitute `typescript` tarball.** The PR changes `integrity` and points `resolved` at any
   URL, at a `file:` tarball committed in the PR, or at a workspace link. The tarball keeps
   `tsc.js`, `_tsc.js` and (after F3) `typescript.js` byte-identical and changes the unpinned files:
   - `lib/lib.*.d.ts`, the standard library G7 type-checks against. Weakened declarations would let
     wrong code pass `tsc --strict` silently.
   - `lib/typescript.d.ts`.
   - `package.json` (fails closed, F2).
   - Never-loaded files such as `_tsserver.js`.

   Effect: **G7 subverted without a visible change to any pinned file.** No new code runs: the
   executed JS is pinned.
2. **Extra packages.** New `dependencies`, `devDependencies`, `optionalDependencies` or nested
   entries are installed into `node_modules`. `--ignore-scripts` keeps them inert at install. They
   run only if repository code imports them, which is a visible diff, and G2 refuses packages only
   in `apps/node/src`. Effect: the trusted base grows past ADR 0002's "exactly one" without a
   failing check, and a reviewer must spot it in lockfile noise.
3. **Fetches from hosts the PR chooses.** `resolved` URLs make CI fetch from those hosts during
   `npm ci`, before any check runs. Integrity still binds the bytes, but to the PR's own values.
4. **Same class, outside the lockfile.**
   - A repository `.npmrc` (registry, `omit`): integrity still holds, and `omit=dev` fails closed
     at the hash step.
   - `package.json` `overrides` or `workspaces`: whether `npm ci` refuses these against an unchanged
     lockfile was not verified, so 6.15 checks them directly.

The worker VM is not exposed: it installs the reviewed tarball from root-owned
`/opt/library-worker/typescript` and checks its hashes (`docs/worker.md:39-42`). The lockfile
only matters on GitHub.

**Is `lockfile.ts` still needed? Yes.**
- The per-file hashes protect only the executed files. Pinning `integrity` and `resolved` makes npm
  verify the whole tarball (all 140 files) against the reviewed sha512. That closes item 1, and
  pinning the key set closes items 2 and 3.
- It must run **before** `npm ci`, as 6.1 says, so that no fetch happens on a changed lockfile.
- What it must check is listed in 6.15.
- A one-line `sha256sum` pin of `package-lock.json` gives the same strength as an interim, and every
  lockfile change already triggers a re-review under 6.10.

## Residual risk

- **The trusted base in the gate process.** About 9 MB of JS now runs in `all.ts` and the gate tests,
  not only in `tsc`. Its capabilities on the approved path are nil (F1), and the job holds no secret.
- **Local runs.** Without the in-process check (6.13), `npm test` on a developer machine loads an
  unpinned `node_modules/typescript/lib/typescript.js`. That machine may hold secrets.
- **Reachability is static and over-approximate.** Its conclusion is an inference from the bundle's
  text, as in the main review. The loading claims under the flag are confirmed only by the first CI
  and VM runs.

## Could not verify

- That `typescript.js` loads and parses under `--disallow-code-generation-from-strings`: nothing was
  run.
- How the VM runner exposes `node_modules/typescript` (r11 is not in any repository).
- That `npm ci` rejects `overrides` or `workspaces` changes against an unchanged lockfile, and that
  it posts an audit request in this configuration. Both come from npm's documentation, not tested.
- Node's loader citations are from the `v24.x` branch head `221ffa5d`, not the exact 24.22.3 tag.

## Sources

- **Tarball.** `https://registry.npmjs.org/typescript/-/typescript-6.0.3.tgz`, fetched with `curl`
  into a new empty directory. Hashed with `shasum -a 256` and `openssl dgst -sha512`, then extracted.
- **Package files.** `lib/typescript.js`, `lib/typescript.d.ts` and `package.json` from that
  extraction. Line numbers are from `lib/typescript.js` unless named otherwise.
- **This repository at `1b20173c`.** `package.json`, `package-lock.json`, `.github/workflows/ci.yml`,
  `tools/verify/tsconfig.json`, `docs/worker.md`, `docs/security/typescript-review.md`, and the
  `biome-review.md` and `eslint-review.md` references.
- **Node.** `nodejs/node` on `v24.x` (`221ffa5d`): `lib/internal/modules/esm/translators.js`,
  `lib/internal/modules/esm/get_format.js`.
