---
title: "Security review: npm typescript (7.0.2, and 6.0.3 as the alternative) as the one dev dependency"
description: "Review under the third-party code rule of the single devDependency allowed by ADR 0002: `tsc --noEmit --strict` and a parser for the G1/G2 import-graph gates, in CI on GitHub-hosted ubuntu-latest (no secrets) and in the isolated worker VM, never at runtime. The latest stable, 7.0.2, is a Go binary behind a JS launcher: it is Microsoft-signed and clean for `tsc --noEmit`, but it installs a second, native package per platform, puts 21 entries in the lockfile, and offers a parser only through an `unstable` API that spawns that binary. 6.0.3, the last JavaScript release, matches the ADR as written: one package with no dependencies and no native code, byte-identical to its git tag, with an in-process parser. Both get APPROVE-WITH-CONDITIONS. The recommendation for ADR 0002 is 6.0.3. The owner decides."
type:     decision
date:     2026-11-26
updated:  2026-11-26
status:   accepted (6.0.3, owner, 2026-11-26)
recommended: ["typescript 6.0.3 (sha512-y2Tvux...qWcdBw==): tsc --noEmit and ts.createSourceFile/ts.preProcessFile, CI and worker VM"]
conditional: ["typescript 7.0.2 plus @typescript/typescript-linux-x64 7.0.2 (and -linux-arm64 7.0.2 for an arm64 VM): tsc --noEmit; parser only through typescript/unstable/sync"]
rejected: ["tsserver, typingsInstaller, tsc --lsp, tsc --api with a pipe, --watch, --build, any language-service plugin, any npx invocation of tsc"]
purpose:  "Type-check src/ and parse its imports for the architecture gates (ADR 0002, docs/verification/README.md G1, G2, G7)"
decision-log: "D4 in docs/decisions-log.md"
---

# Security review: `typescript` as the one dev dependency

**Scope.** ADR 0002 allows one devDependency, `typescript`, pinned to one exact version with its
integrity hash. It has two jobs:

1. `tsc --noEmit --strict` (gate G7);
2. the parser that the import-graph gates G1 and G2 (`tools/verify/`) use instead of regular
   expressions.

It runs in two places. One is CI on GitHub-hosted `ubuntu-latest`, with no secrets. The other is
the isolated worker VM, which has no internet, no credentials and no shared folders
(`docs/worker.md`). It never runs at application runtime: Node 24 strips types itself.

Out of scope and **not approved**: `tsserver`, `typingsInstaller`, `tsc --lsp`, editor
integration, language-service plugins, `--watch`, `--build`, and any use outside this repository.

**Method.** The registry was queried read-only with `npm view`. Five tarballs were fetched with
`npm pack --ignore-scripts`, each into a new, empty directory:

- `typescript` 7.0.2;
- `@typescript/typescript-linux-x64` 7.0.2;
- `@typescript/typescript-linux-arm64` 7.0.2;
- `typescript` 6.0.3.

Each tarball was checked like this:

- Its sha512 and sha1 were recomputed with `openssl` and `shasum` and compared with
  `dist.integrity` and `dist.shasum`.
- Its npm registry ECDSA signature was checked with `openssl dgst -verify` against npm's published
  key.
- It was extracted with `tar` and read statically with `grep`, `file` and `strings`.

For 7.0.2, the Go source at the release commit was downloaded from codeload and grepped. Its PGP
signature was checked with a small RSA PKCS#1 v1.5 verifier written for this review, with a
negative control. For 6.0.3, every packaged file was compared with the git blob at its tag through
the GitHub API. **Nothing was installed and no package code was run**: no `node`, no `tsc`, no
`npm install`.

Paths below are inside the package (`package/` in the tarball). Line numbers are from the shipped
files, or from the source at commit `2bd066d8` for Go.

## Verdicts (recommendations; the owner decides)

| Component | Pin | Verdict |
|---|---|---|
| **`typescript` 6.0.3**: `tsc --noEmit --strict`, plus `ts.createSourceFile` / `ts.preProcessFile` for G1/G2 | `sha512-y2TvuxSZPDyQakkFRPZHKFm+KKVqIisdg9/CZwm9ftvKXLP8NRWj38/ODjNbr43SsoXqNuAisEf1GdCxqWcdBw==` (sha1 `90251dc007916e972786cb94d74d15b185577d21`, tarball SHA-256 `33cd0ee1beaa8c9e9d15a9da836c62ddea4c34a42d7c2d349dbc80d94165d22a`) | **APPROVE-WITH-CONDITIONS (§6). Recommended for ADR 0002** |
| **`typescript` 7.0.2** (latest stable): `tsc --noEmit --strict` | `typescript` `sha512-8FYau96o3NKOhbjKi/qNvG/W5jhzxkbdm5sj9AbZ/5T5sWqn3hJgLfGx27sRKZWTvyzCP8dLRBTf5tBTSRVUNA==`, plus `@typescript/typescript-linux-x64` `sha512-EYdf2cNg7rgCWJnxCdJ+F3V39O8ihb37eHAu1LK8oAFizgTQbPOK7zHHXbPt8rX24COqODXeI3sIf0fCXG7H/A==` (and `@typescript/typescript-linux-arm64` `sha512-Qh4eU4/y3yDjnfjjyPYihMj5/ODIlmt+Bzu17OI+fiSRDW57QmU5SiN63exPRNJPKUzcc1INa1NXdrJ+MqHjUQ==` for an arm64 VM) | **APPROVE-WITH-CONDITIONS (§6)** |
| 7.0.2 as the G1/G2 parser, through `typescript/unstable/sync` | same | **APPROVE-WITH-CONDITIONS, not recommended.** It is the same reviewed binary, but the API is marked unstable and spawns a process (§3.3) |
| `tsserver`, `typingsInstaller`, `--lsp`, `--api` with `pipe`, plugins, `npx tsc` | n/a | **NOT APPROVED** |

**Read this first.** The brief asked for the latest stable release, which is 7.0.2. TypeScript 7
is the Go port (formerly `microsoft/typescript-go`), and it changes three things ADR 0002 assumes:

- **It is not one package.** `typescript` 7.0.2 lists 20 platform packages as
  `optionalDependencies`, and npm installs the one that matches the platform. So CI installs two
  packages, and the lockfile records all 21. A VM on a different architecture needs a third one.
- **The compiler is a 24 MB statically linked Go executable** (`lib/tsc` in the platform package).
  It cannot be read as source. The trust in it rests on Microsoft's PGP signature and on matching
  its build info to the tagged source (§2.2).
- **There is no in-process parser.** `require("typescript")` exports only the version string
  (`lib/version.cjs`). The AST is reachable only through `typescript/unstable/sync`, which spawns
  the binary in `--api` mode.

6.0.3 is the last JavaScript release. It is one package with no dependencies, no lifecycle
scripts and no native code. Its 139 shipped files are byte-identical to the `v6.0.3` tag, and
`ts.createSourceFile` is a pure function on a string. Its weakness is the future: the
`release-6.0` branch has had no commit since 2026-04-15 (§1).

## 1. Trust signals

| Signal | Finding |
|---|---|
| Owner | `microsoft/TypeScript`: created 2014-06-17, Apache-2.0, 111,914 stars, 14,572 forks, about 1,100 contributors (contributors API, anonymous included), last push 2026-11-26. OpenSSF Scorecard badge in the README |
| Go port | `microsoft/typescript-go`: created 2024-09-19, 26,057 stars, **archived** (last push 2026-08-31). The release now lives in `microsoft/TypeScript`; the `v7.0.2` release there says "originally released at typescript-go/releases/tag/typescript%2Fv7.0.2" |
| npm package | `typescript` was created 2012-10-01 and has 3,896 published versions, nightlies included. `latest` is 7.0.2, `rc` 7.0.1-rc, `beta` 7.1.0-beta, `next` 7.1.0-dev.20261126.1 |
| npm maintainers | 7.0.2 has seven: `microsoft1es`, `typescript-bot`, `typescript-deploys`, `microsoft-oss-releases` (Microsoft addresses), plus the TypeScript team members `weswigham`, `andrewbranch` and `jakebailey`. 6.0.3 has the same list without `microsoft-oss-releases`. Publisher: 7.0.2 `microsoft1es` (Microsoft's 1ES pipeline account), 6.0.3 `typescript-bot` |
| Release process | Releases are built and published by an internal Microsoft pipeline. Only CI, CodeQL and a compliance pipeline are in the repo (`.github/workflows/`, `_build/azure-pipelines.compliance.yml`). Release commits are unsigned (`2bd066d8`, `050880ce`), and so are the version bumps by `typescript-bot` |
| Security process | `SECURITY.md` routes reports to MSRC. No GitHub or OSV advisory exists against npm `typescript` (§4) |
| 6.x maintenance | `release-6.0`'s last commits (2026-04-07 and 04-15) are two ATA hardening picks, "Harden ATA package name filtering" (#63368) and "Also check package name validity" (#63401), then "Bump version to 6.0.3 and LKG". There has been no 6.0.x since. Whether Microsoft will patch 6.x again is not known |

## 2. Version and release artifacts

### 2.1 Registry facts

| | `typescript` 7.0.2 | `@typescript/typescript-linux-x64` 7.0.2 | `typescript` 6.0.3 |
|---|---|---|---|
| Published | 2026-07-08T15:55:18Z | 2026-07-08T15:50:21Z | 2026-04-16T23:38:27Z |
| License | Apache-2.0 | Apache-2.0 | Apache-2.0 |
| `dependencies` | the same 20 `@typescript/typescript-<os>-<cpu>` 7.0.2 entries as `optionalDependencies` (registry view) | none | **none** |
| `scripts` | none | none | repo dev scripts only (`build`, `test`, `lint`, `setup-hooks` and others, run by `hereby`); **no** `preinstall`, `install`, `postinstall` or `prepare` |
| `bin` | `tsc` → `bin/tsc` | none | `tsc` → `bin/tsc`, `tsserver` → `bin/tsserver` |
| `os` / `cpu` | n/a | `linux` / `x64` | n/a |
| `gitHead` | `2bd066d87f5bafd315be9f40889d0a60b9e58e0b` | same | `050880ce59e30b356b686bd3144efe24f875ebc8` |
| Files / size | 416 files, tarball 365,612 B | 114 files, tarball 9,669,334 B | 140 files, tarball 4,515,854 B, unpacked 24,346,827 B |
| `dist.shasum` | `9ec773d7954a8c182c17cc5bbd575aa28bc51582` | `73269cb0baba50aea0ca060445a6b88e583f1ce2` | `90251dc007916e972786cb94d74d15b185577d21` |
| `dist.tarball` | `https://registry.npmjs.org/typescript/-/typescript-7.0.2.tgz` | `https://registry.npmjs.org/@typescript/typescript-linux-x64/-/typescript-linux-x64-7.0.2.tgz` | `https://registry.npmjs.org/typescript/-/typescript-6.0.3.tgz` |
| Tarball SHA-256 (computed) | `da2513f4b95176d6dde8b51aab7afe8a927656c9d277369793f77f7e59371c08` | `7ecad6f67377e831856367ab062ef394f21506a611405bf8ac0ff039348637d3` | `33cd0ee1beaa8c9e9d15a9da836c62ddea4c34a42d7c2d349dbc80d94165d22a` |

`@typescript/typescript-linux-arm64` 7.0.2 has sha1 `d9334d96d6dac6ff85da9c865588948de939e91f` and
tarball SHA-256 `c83d931ac9dd7549cde6e71246aa9d6a9812843023df3e277fe3b5dcf41dd0ea`. It has no
scripts and declares `os: linux`, `cpu: arm64`.

**Integrity.** For all four tarballs, the recomputed sha512 and sha1 equal `dist.integrity` and
`dist.shasum`.

**Registry signatures.** All four `dist.signatures` (`{name}@{version}:{integrity}`, ECDSA P-256)
verify with `openssl` against npm's current key `SHA256:DhQ8wR5APBvFHLF/+Tc+AYvPOdTpcIDqOhxsBHRwC7U`
from `registry.npmjs.org/-/npm/v1/keys`.

**Provenance.** There is **none**. `https://registry.npmjs.org/-/npm/v1/attestations/<pkg>@<v>`
returns 404 for all four, so there is no SLSA or Sigstore link from a tarball to a CI build.

**GitHub releases.** The release asset digests match the npm tarballs:

- `microsoft/TypeScript` release `v7.0.2`: `typescript.tgz` is `sha256:da2513f4…1c08`,
  `typescript-linux-x64.tgz` is `sha256:7ecad6f6…37d3` and `typescript-linux-arm64.tgz` is
  `sha256:c83d931a…d0ea`.
- `v6.0.3`: `typescript-6.0.3.tgz` is `sha256:33cd0ee1…d22a`.

Neither release is immutable (`immutable: false`), so the pin is the integrity hash, not the
release.

### 2.2 Tags and source

- **6.0.3.** Tag `v6.0.3` → `050880ce` ("Bump version to 6.0.3 and LKG", 2026-04-15), which equals
  `gitHead`. The release branch commits the built compiler ("LKG") under `lib/`. **All 139
  packaged files except `package.json` have the same git blob SHA-1 as the files at the tag.**
  `package.json` differs from the tag's only by npm's added `"gitHead"` line. The shipped code is
  therefore exactly what Microsoft committed. That committed `lib/` is itself a build product, and
  it was not rebuilt from `src/` here.
- **7.0.2.** `gitHead` `2bd066d8` is the `typescript/v7.0.2` tag in `microsoft/typescript-go`
  ("Merge branch 'main' into ts7-release", Jake Bailey, 2026-07-08T04:22:40Z). In
  `microsoft/TypeScript`, tag `v7.0.2` is `1e4744d6`: the same author, time and message, imported
  with new SHAs, so it cannot be compared by SHA.
  - The JS launcher matches the source at `2bd066d8` (`_packages/native-preview/`).
    `lib/getExePath.js`, `lib/version.cjs` and all of `vendor/vscode-jsonrpc/` are identical.
    `lib/tsc.js` is identical to `lib/tsgo.js`, and `bin/tsc` differs only in that file name.
  - `dist/` is compiled from `_packages/native-preview/src/`. It was grepped, not diffed.
- **The Go binaries** (`lib/tsc`: x64 SHA-256 `4f2de678286401759b3fb4475bafe35b8f32b4b3a07d92642bbf37eadc9b34a4`,
  24,101,026 B; arm64 `f86e8070c267b12d6c119bf567cb82d8b245e9d93da1864bc7c603cea10a8b2f`):
  - **Signature.** Each has a detached PGP signature, `lib/tsc.sig` (made 2026-07-08T05:57:36Z and
    05:57:38Z, issuer `EB3E94ADBE1229CF`). Both **verify against "Microsoft (Release signing)
    <gpgsecurity@microsoft.com>", fingerprint `BC52 8686 B50D 79E3 39D3 721C EB3E 94AD BE12 29CF`**,
    the key published at `packages.microsoft.com/keys/microsoft.asc`. The negative control (a
    truncated binary) fails.
  - **Build info** (from `strings`): module `github.com/microsoft/typescript-go`,
    `vcs.revision=2bd066d87f5bafd315be9f40889d0a60b9e58e0b`. It was built with
    `go1.26.4-1-microsoft` (`microsoft_systemcrypto=1`) with `CGO_ENABLED=0`, `-trimpath=true` and
    `-tags=noembed`.
  - **`vcs.modified=true`**: the release was built from a modified working tree, so
    reproducibility from the tag is not established.
  - **Go modules linked:** `go-json-experiment/json`, `klauspost/cpuid/v2` 2.2.10,
    `mackerelio/go-osstat` 0.2.7, `zeebo/xxh3` 1.1.0, and `golang.org/x/{sync 0.21.0, sys 0.46.0,
    term 0.44.0, text 0.38.0}`. That matches `go.mod` at the tag.

## 3. Static audit

### 3.1 Install time

Neither version runs anything when installed:

- **No lifecycle scripts** in any of the four packages (§2.1).
- **No `binding.gyp`** and **no `.node` files**, so npm has no implicit `node-gyp` build to run.
- All tarball entries are regular files with mode 644, except the executables (755): `bin/tsc` and
  `bin/tsserver` in 6.0.3, `bin/tsc` in 7.0.2 and `lib/tsc` in the platform packages.
- There are no symlinks, no setuid bits, and no absolute or `..` paths.

The only install-time effect is the `.bin` links: `tsc` (both versions) and `tsserver` (6.0.3).
`--ignore-scripts` is still a condition: it protects against a future lockfile drift, not against
these packages.

### 3.2 `tsc --noEmit --strict`

**6.0.3.** The call chain is `bin/tsc:2` → `lib/tsc.js:8` → `lib/_tsc.js` (6.2 MB, 134,465 lines,
an esbuild bundle that is not minified). The only `require`s in `_tsc.js` are:

| Module | Where | When |
|---|---|---|
| `fs`, `path`, `os` | `sys` set-up, `:4875` onward | always; reads, plus emit, tsbuildinfo, trace and profile writes (`:2676`, `:2911`, `:4945`, `:5081-5084`) |
| `crypto` | `:4884` | `createHash`, for build-info signatures |
| `perf_hooks` | `:2501` | timing |
| `inspector` | `:5030` | only with `--generateCpuProfile` (`:132745`, `:132766`) |
| `source-map-support` | `:4990` | only when `NODE_ENV=development` (`:134458`). It is not shipped, so it resolves through `node_modules` in parent directories |

- **Absent from `_tsc.js` and `typescript.js`:** `child_process`, `net`, `http`, `https`, `tls`,
  `dgram`, `worker_threads`, `vm`, `eval(`, `new Function(`, `fetch(`, `XMLHttpRequest` and
  `WebSocket`. The one `"child_process"` string (`_tsc.js:19952`) is in the list of Node built-in
  module names that module resolution uses.
- **Environment variables read:** `TSC_WATCHFILE`, `TSC_WATCHDIRECTORY`, `TSC_NONPOLLING_WATCHER`
  and `TSC_WATCH_POLLING*` (watch only); `NODE_ENV` (debug assertions, `:5289`, and the
  source-map-support load); `NODE_INSPECTOR_IPC` and `VSCODE_INSPECTOR_OPTIONS` (debug-mode
  detection); `NO_COLOR`, `FORCE_COLOR`, `TERM`, `COLORTERM`, `WT_SESSION` and `TERM_PROGRAM`
  (output colour).
- **`lib/tsc.js:3-5` calls `module.enableCompileCache()`.** With no directory given, Node 24 writes
  V8 code cache to `$NODE_COMPILE_CACHE`, or else to `os.tmpdir()/node-compile-cache`.
  `NODE_DISABLE_COMPILE_CACHE=1` turns it off (Node `doc/api/module.md:411-417` on `v24.x`). **This
  is the one write outside the project on the `tsc` path.**

**7.0.2.** The call chain is `bin/tsc` → `lib/tsc.js`, a 28-line launcher:

1. `lib/getExePath.js:37-50` resolves `@typescript/typescript-${process.platform}-${process.arch}`
   and checks that its `lib/tsc` exists.
2. `lib/tsc.js:11` replaces the process with that binary (`process.execve`). If that fails, it
   runs the binary with `execFileSync` (`:19`).

In the Go source, `cmd/tsgo/main.go:21-30` sends everything except a first argument of `--lsp` or
`--api` to `execute.CommandLine`:

- **Process execution.** The only non-test `os/exec` use is `cmd/tsgo/lsp.go:59`, which runs `npm`
  for automatic type acquisition in `--lsp` mode.
- **Network.** The only non-test `net` use is `internal/api/transport_unix.go:15`, a Unix socket
  used only with `--api --pipe` (`cmd/tsgo/api.go:20`, `:44-48`).
- **Linked code** (symbol counts in the binary): `net/http` and `crypto/tls` are not linked at
  all; `net` (435 symbols) and `os/exec` (46) are, for the two paths above.
- **Writes outside the project.** The typings cache under `os.UserCacheDir()`
  (`internal/vfs/osvfs/os.go:229-241`) is used only from `lsp.go:45`. The only environment
  variable outside tests is `TS_GO_DEBUG_STACK_LIMIT` (`internal/core/core.go:25`).

**`tsc --noEmit` reaches none of these.** Nothing in 7.0.2 runs JavaScript or loads a plugin.

### 3.3 The parser for G1/G2

**6.0.3.** Use `lib/typescript.js` (9.1 MB, 201,039 lines, the package `main`):

- `ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, false, ts.ScriptKind.TS)`
  (`:33121`), or `ts.preProcessFile(text)` (`:145294`). The second returns import and
  re-export specifiers directly.
- Both are pure functions on a string that we read ourselves with `node:fs`.
- Loading the module builds `sys` at once (`:8269`), which loads `fs`, `path` and `os`
  (`:8273-8275`). It reads environment variables but writes nothing.
- There is no compile-cache shim on this path.
- The same capability grep as §3.2 is clean.

The arbitrary-module loader `sys.require` (`:8403-8405`) is used only by the server's plugin
loader, `importServicePluginSync`/`Async` (`:187988-188018`). The gate never creates a language
service or `ts.server` object, so that code stays cold.

**7.0.2.** There is no JavaScript parser. `dist/ast/scanner.js` is a tokenizer, and
`createSourceFile` in `dist/ast/factory.generated.js:3036` only builds a node. The AST comes from
`typescript/unstable/sync`:

1. `dist/api/sync/client.js:14-36` spawns the binary with `--api --cwd <dir>` through
   `dist/api/syncChannel.js:126`, with `stdio: ["pipe","pipe","inherit"]`.
2. It exchanges MessagePack over those pipes, and the client decodes the nodes
   (`dist/api/node/`).

Points of note:

- `dist/api/options.js:9` honours `options.tsserverPath` in place of the reviewed binary, so it
  can run any executable.
- The async client (`dist/api/async/client.js:33`, `:56`, `:74`) can also connect to a socket
  through the vendored `vscode-jsonrpc` 9.0.0 (MIT, Microsoft), which uses `net` and `crypto`
  (`vendor/vscode-jsonrpc/lib/node/main.js:56-60`).
- The export names say `unstable`, so the API can change in any release. That is a maintenance
  cost, not a security finding, once the version is pinned.

### 3.4 `tsserver` and `typingsInstaller` (6.0.3; not approved, not reachable)

These two are the only parts of the package that start processes or use the network:

- `lib/_tsserver.js:50-54` requires `child_process`, `fs`, `net`, `os` and `readline`.
- `lib/_typingsInstaller.js:43` requires `child_process`. It runs
  `npm install --ignore-scripts types-registry@<tag>` (`:126`) and installs `@types/*` packages
  (`:163`) into a global cache. That is the network path.

Neither is reachable from `bin/tsc` or from `require("typescript")`: `typescript.js` has no
`child_process` or `net`. The ATA hardening in 6.0.3 (§1) touched this code.

### 3.5 Configuration that could load other code

- **`extends`** (6.0.3 `_tsc.js:39436-39449`, resolver `:40925`) reads **JSON only**. A package
  name would be looked up in `node_modules`, and there is none.
- **`plugins`** (`_tsc.js:37896`, category "Editor Support") is read only by the language service.
  `tsc` ignores it. 7.0.2 parses the option but has no plugin host.
- **Types.** If `types` is unset, `tsc` includes every `node_modules/@types/*`. Those are
  declaration files that are read, never run.

None of these runs code under `tsc`. The conditions in §6 still keep them out, so that a future
editor, a tool, or a worker patch to `tsconfig.json` cannot quietly change that.

### 3.6 Obfuscation and binaries

- **6.0.3:** 140 files, all text: JS, `.d.ts`, JSON and localized messages. The longest lines are
  Unicode identifier tables (`_tsc.js:8201`, 10,363 chars). There are no base64 runs of 200 or more
  characters and no minification.
- **7.0.2 JS:** the same. The longest line is a Unicode table in `dist/ast/scanner.js`. It ships
  source maps.
- **7.0.2 platform packages:** the ELF executable, its `.sig`, 108 `lib.*.d.ts` files and
  licences. The binary is stripped. It was inspected only through `strings` and its Go build info.

## 4. Dependencies and advisories

- **6.0.3** has no dependencies, and its lockfile entry is the only one.
- **7.0.2:**
  - The lockfile carries `typescript` plus 20 optional platform entries. npm v7 and later record
    every optional platform package, with its integrity, so the lockfile stays portable; this was
    not tested here.
  - Only the matching platform package is installed.
  - The vendored `vscode-jsonrpc` 9.0.0 is inside the package, not a dependency.
- **OSV and GitHub advisories:** none for npm `typescript` 7.0.2 or 6.0.3, none for
  `vscode-jsonrpc` 9.0.0, and none for the linked Go modules except `golang.org/x/text` 0.38.0
  (GO-2026-5970, GO-2026-6629).
- **The Go 1.26.4 standard library** has 25 OSV entries. Nearly all are in packages the binary
  does not link (`net/http`, `crypto/tls`, `crypto/x509`, `html/template`, `encoding/xml`,
  `encoding/asn1`, `os.Root`). Two are in linked packages:
  - **GO-2026-5970**, an infinite loop on invalid input in `x/text/unicode/norm` (72 symbols
    linked);
  - **GO-2026-6218**, quadratic `net/url` path resolution.

  The worst case is a hang on crafted input. The input is our own source, and the CI job timeout
  bounds it. `govulncheck` (call-graph reachability) was not run.

## 5. Use in CI and in the worker VM

For 6.0.3:

```yaml
# Reviewed in docs/security/typescript-review.md. Any change to the pin is a new review.
- run: npm ci --ignore-scripts --no-audit --no-fund
- run: node tools/verify/lockfile.ts   # exactly one package, typescript@6.0.3, with the reviewed integrity
- run: ./node_modules/.bin/tsc --noEmit --strict -p tsconfig.json
  env:
    NODE_DISABLE_COMPILE_CACHE: "1"
- run: node tools/verify/all.ts       # G1/G2 import typescript and call createSourceFile / preProcessFile only
```

`tools/verify/lockfile.ts` is our own small check, not yet written. It reads `package-lock.json`
and fails unless `packages` has exactly two keys, `""` and `node_modules/typescript`. The
`version` must be `6.0.3`, the `integrity` the value above, and the `resolved` URL
`https://registry.npmjs.org/typescript/-/typescript-6.0.3.tgz`.

For 7.0.2, the check instead expects `node_modules/typescript` plus the 20
`node_modules/@typescript/typescript-*` entries, each at 7.0.2 and marked `optional`. The two
integrity values for linux-x64 and linux-arm64 must equal those above. The other 18 were not
reviewed, and they are never installed on Linux x64 or arm64.

**Worker VM (no internet).**

1. Copy the reviewed tarball into the VM: `typescript-6.0.3.tgz`, or for 7.0.2 the `typescript`
   tarball plus the platform tarball for the VM's architecture.
2. Check its sha512 against this review.
3. Add it to npm's cache, for example with `npm cache add <file>`.
4. Run `npm ci --offline --ignore-scripts`.

This sequence was not tested. The VM's architecture is not recorded in `docs/worker.md`. A Linux
VM on an Apple-silicon host is usually arm64, which for 7.0.2 means
`@typescript/typescript-linux-arm64`.

## 6. Conditions (both versions)

1. **Exact pin.** `"devDependencies": { "typescript": "6.0.3" }` (or `"7.0.2"`), with no range,
   no `dependencies` and nothing else. `package-lock.json` is committed and carries the integrity
   values in §Verdicts. The lockfile check in §5 runs before anything else.
2. **Install.** `npm ci --ignore-scripts --no-audit --no-fund`. Never `npm install`, `npm update`
   or `npx`.
3. **Call `tsc` by path.** Use `./node_modules/.bin/tsc` or `npm exec --no -- tsc`, **never
   `npx tsc`.** npm treats non-TTY and CI runs as `--yes`. If the local install is missing, `npx
   tsc` downloads the unrelated, deprecated npm package `tsc` (2.0.4, maintainers `basarat` and
   `orta`) and runs it.
4. **Commands.** Only `tsc --noEmit --strict -p tsconfig.json` and the parser calls below. Never
   `tsserver`, `typingsInstaller`, `--watch`, `--build`, `--generateTrace`,
   `--generateCpuProfile`, or 7.0.2's `--lsp` or `--api --pipe`. No editor language service in the
   VM or in CI.
5. **Parser calls.**
   - 6.0.3: only `ts.createSourceFile` and `ts.preProcessFile`, on text the gate reads itself. No
     `createProgram`, `createLanguageService`, `ts.server` or `sys.require`.
   - 7.0.2: only `typescript/unstable/sync` with spawn options. No `tsserverPath`, no `pipe`, no
     async client and no `fs` callbacks.
6. **`tsconfig.json`.**
   - No `plugins`.
   - `extends` only to a relative path inside the repo, or not at all.
   - `"types": []`, or an explicit list, and no `typeRoots` outside the repo.
   - No `incremental`, `composite` or `tsBuildInfoFile`, so nothing is written with `--noEmit`.
   - `tsconfig.json` sits under `tools/verify/**` or another protected path, so a worker patch
     cannot change it without the owner (`docs/worker.md`).
7. **Environment.** Set `NODE_DISABLE_COMPILE_CACHE=1` for `tsc` (6.0.3), or point
   `NODE_COMPILE_CACHE` at a job-local directory. Never set `NODE_ENV=development` for `tsc`
   (6.0.3 would then try to load `source-map-support` from any parent `node_modules`). No secrets
   in the job or the VM, as today.
8. **Never at runtime.** The application's start command and any built artifact do not load
   `typescript`. Node 24 strips types on its own (ADR 0002).
9. **Scope.** This repository only: CI on GitHub-hosted `ubuntu-latest`, and the worker VM.
10. **Re-review** on any version change, patch releases included, on any new lockfile entry, and on
    the other triggers below.

11-16. **The V-6 parser API, the hash pin on `lib/typescript.js`, fail-closed parse diagnostics, the
    lockfile check and new re-review triggers**: conditions 6.11 to 6.16 are in the
    [addendum](typescript-review-addendum-v6.md) (APPROVE-WITH-CONDITIONS, 2026-11-30; owner: D53).

## Residual risk

1. **A compromised publisher or pipeline.** No npm provenance, unsigned release commits and an
   internal release pipeline mean we trust Microsoft's account and build systems. The pin stops a
   later change from reaching us silently. For 6.0.3, the tag equality shows the package is what
   Microsoft committed. For 7.0.2, the PGP signature shows Microsoft signed the binary.
2. **7.0.2's binary was not rebuilt.** `vcs.modified=true` means its exact inputs are unknown. Its
   behaviour is inferred from the source at the tag and from the symbols it links, not proven.
3. **6.0.3 may receive no more fixes.** For a type checker that runs on our own code with no
   secrets, an unpatched bug is mostly a correctness or denial-of-service risk, not an exfiltration
   path.
4. **The code is large.** About 15 MB of JS (6.0.3) or 24 MB of native code (7.0.2) runs with the
   job's permissions. In both places that means no secrets, a read-only checkout and, in the VM,
   no network.

## Re-review if

- any version, integrity or lockfile entry changes;
- the gate needs anything beyond §6.5 (for example a `Program` for type-aware rules);
- `tsserver`, an editor or a plugin is wanted;
- the job gains a secret, a write token or network access in the VM;
- `typescript` gains a lifecycle script, a new dependency or a change of publisher;
- the VM's architecture changes (for 7.0.2: a different platform package);
- an advisory is published against `typescript`, or against Go or `x/text` in a path `tsc` uses.

## Adjacent findings (outside this file, not changed)

- `docs/worker.md` ("In CI") and `docs/verification/README.md:123` show `npx tsc --noEmit
  --strict`. Under condition 3 that becomes `./node_modules/.bin/tsc --noEmit --strict -p
  tsconfig.json`. Those files were not edited.
- ADR 0002 says "One dev dependency" and "exactly one `devDependency`". Both stay literally true
  with 7.0.2, but the installed set is two packages and the lockfile has 21 entries. If 7.x is
  chosen, the ADR's consequences should say so.

## Could not verify

- **Nothing was run.** That `tsc --noEmit` writes nothing but the compile cache, that `npm ci`
  records all 20 platform entries for 7.0.2, and that the offline VM install works are all inferred
  from code and documentation.
- **The 7.0.2 binary** was not disassembled or rebuilt. Only two of its 20 platform packages
  (linux-x64, linux-arm64) were downloaded. `dist/*.js` was grepped, not diffed against
  `_packages/native-preview/src/`.
- **6.0.3's bundles** (335,000 lines in all) were grepped for capabilities, not read in full. The
  committed LKG was not rebuilt from `src/`.
- **Signatures.** Microsoft's key came from `packages.microsoft.com` over HTTPS, and its
  fingerprint was not checked through a second channel. `gpg` was not run: the PGP and npm
  signatures were checked with a hand-written verifier and `openssl`. GitHub asset digests are
  computed by GitHub, and the releases are not immutable.
- **Go advisories** were matched by package linkage (symbols in the binary), not by `govulncheck`.
- **The future of 6.x** and **the worker VM's architecture** are not known.
- **The GitHub tree listing for `v6.0.3`** came back marked truncated. Every packaged file was in
  it and matched, but files present only in git were not looked for.

## Sources

- npm registry: `npm view typescript dist-tags versions time`, `npm view typescript@7.0.2`,
  `@6.0.3`, `@typescript/typescript-linux-x64@7.0.2`, `@typescript/typescript-linux-arm64@7.0.2`;
  `https://registry.npmjs.org/-/npm/v1/keys`; `…/-/npm/v1/attestations/<pkg>@<v>` (404).
- Tarballs: the four `dist.tarball` URLs above, downloaded, hashed and extracted.
- GitHub: `repos/microsoft/TypeScript` (repo, tags, `releases/tags/v7.0.2`, `v6.0.3`, branches,
  `release-6.0` commits, `contents/lib` and `git/trees` at `050880ce`, `SECURITY.md`),
  `repos/microsoft/typescript-go` (repo, tags, releases, commit `2bd066d8`), and the source
  tarball at `2bd066d8` from codeload.
- Signing key: `https://packages.microsoft.com/keys/microsoft.asc`.
- Advisories: `https://api.osv.dev/v1/query`, `/v1/querybatch`, `/v1/vulns/<id>`; GitHub
  `advisories?ecosystem=npm&affects=typescript`.
- Node 24 compile cache: `nodejs/node` `doc/api/module.md` on `v24.x`; `npm help exec` (npm
  11.6.2) for the `--yes` default.
- This repo: `docs/adr/0002-zero-third-party-dependencies.md`, `docs/worker.md`,
  `docs/verification/README.md`, `docs/decisions-log.md` (D4).

## Outcome

Approved by the owner on 2026-11-26: **typescript 6.0.3**, with every condition above. 7.0.2 is not approved.
