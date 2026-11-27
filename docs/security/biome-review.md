---
title: "Security review: npm @biomejs/biome 2.6.9 as a second dev dependency"
description: "Review under the third-party code rule of @biomejs/biome 2.6.9 (linter and formatter) as a second devDependency next to typescript 6.0.3. It would run `biome lint` and a check-only `biome format` (or `biome ci`) in CI on GitHub-hosted Linux x64 and in the isolated Linux arm64 worker VM, never on a developer Mac and never at runtime. Biome is a 92-100 MB stripped Rust executable behind a 108-line Node launcher, and npm installs it as one platform package out of ten optional ones. Every tarball matches its integrity, its npm registry signature and its SLSA provenance, which ties it to biomejs/biome's Release workflow run 45415715433 at commit cfef4254 (tag @biomejs/biome@2.6.9). The binaries also match the GitHub release assets and their GitHub artifact attestations. Nothing runs at install. At run time the binary has an HTTP client used only by `biome upgrade`, spawns `git`, `node` and `brew` only from commands that are not approved, and runs JavaScript plugins in an embedded engine (Boa) if biome.json lists any. It also searches parent directories and the user config directory for a config file. Verdict: APPROVE-WITH-CONDITIONS. The owner decides."
type:     decision
date:     2026-11-27
updated:  2026-11-27
status:   proposed (reviewer recommendation, 2026-11-27; owner decides)
recommended: ["@biomejs/biome 2.6.9 (sha512-RelCBD...dPQA==) with @biomejs/cli-linux-x64 2.6.9 (CI) and @biomejs/cli-linux-arm64 2.6.9 (VM, glibc): `biome lint` and `biome format` without --write, or `biome ci`, with --config-path, CI and worker VM only"]
rejected: ["biome upgrade, biome migrate (eslint/prettier/stylelint), start/stop/lsp-proxy/__run_server/--use-server, --write/--fix/--unsafe, --changed/--staged/--since, plugins (GritQL or JS), extends of packages, npx biome, any use on a developer Mac"]
purpose:  "Lint and format check of the repository's own source"
status:   accepted (owner, 2026-11-27: "Biome from Dec 1 (Recommended)"); adopt on or after 2026-12-01 under the conditions in section 7
updated:  updated by hand, 2026-11-27
---

# Security review: `@biomejs/biome` 2.6.9 as a second dev dependency

**Scope.** The repository allows one devDependency, `typescript` 6.0.3 (see
`docs/security/typescript-review.md`). This review covers adding `@biomejs/biome` 2.6.9 as a
second one, for two jobs:

1. `biome lint` over the repository's source;
2. a formatting check that writes nothing.

It runs in two places: CI on GitHub-hosted Linux x64 (no secrets), and the isolated worker VM
(Linux arm64, no internet, no credentials). It never runs on a developer Mac and never at
application runtime. It is installed with `npm ci --ignore-scripts` from a committed lockfile.

Out of scope and **not approved**:

- the editor extension and LSP;
- the daemon;
- `biome upgrade` and `biome migrate`;
- plugins;
- any use outside this repository.

**Method.**

- The registry was queried read-only with `npm view`.
- Three tarballs were fetched with `npm pack --ignore-scripts`, each into a new, empty directory
  under the review scratchpad: `@biomejs/biome` 2.6.9, `@biomejs/cli-linux-x64` 2.6.9 and
  `@biomejs/cli-linux-arm64` 2.6.9.
- Each tarball was checked like this:
  - its sha512, sha1 and sha256 were recomputed with `openssl` and `shasum`;
  - its two npm registry ECDSA signatures were checked with `openssl dgst -verify`, with a
    negative control;
  - its two npm attestations (npm publish attestation and SLSA provenance v1) were decoded. Each
    DSSE signature was checked with `openssl`: the publish attestation against npm's key, and the
    SLSA one against the key in its Fulcio certificate. That certificate was chained to the
    Sigstore root from `sigstore/root-signing` `trusted_root.json` at the Rekor integration time,
    and the Rekor entries were fetched by log index. Negative controls were run: a tampered
    payload, and the certificate at today's date.
- The binaries were checked with `gh attestation verify` against `biomejs/biome`, with a negative
  control, and compared with the GitHub release assets.
- The binaries were read with `file`, `strings` and `nm -D` only.
- The Rust source at the release commit was downloaded from codeload and grepped.

**Nothing was installed and nothing from a package was run**: no `npm install`, no `node` on the
launcher, no execution of the binary.

Paths below are inside the package (`package/` in the tarball), or in the source tree at commit
`cfef4254da12420b9c832ad4ba45e2f75f0f3f34`.

## Verdicts (recommendations; the owner decides)

| Component | Pin | Verdict |
|---|---|---|
| `@biomejs/biome` 2.6.9 (launcher, schemas) | `sha512-RelCBDzTXu4DBU8c35P4iMrDO80SUjW0OgjDA7CT1z3UcCU5IclWTZ2XnMelI4frQL//xg2K2BQxAhcOKxdPQA==` (sha1 `a0815bf6ea63992b4e446ed73533edc9c628ecfb`, tarball SHA-256 `09fd9491ff146b0c0b333978431eaa932d515f68c8afdf755a0f90bec1237e71`) | **APPROVE-WITH-CONDITIONS (§6)** |
| `@biomejs/cli-linux-x64` 2.6.9 (CI) | `sha512-uVrqS0HDjRzFlx88ZpfmlZvJ+xIwTU+110vunzrYvZQ5OqXl/1ugMTNvAs61hejH7jh7iequKJwagRVarrYcSQ==` (sha1 `94cb8d6b1f3a5e89cc00a84a78d00414a5cc5e10`, tarball SHA-256 `73c696335a61c75c9e991338c6e485610ba107decfe8f86b84a28764b128b4dd`) | **APPROVE-WITH-CONDITIONS (§6)** |
| `@biomejs/cli-linux-arm64` 2.6.9 (worker VM, glibc) | `sha512-x73OpQSuQLuvNfzXWEjf0mK95NxlJQX4eG/jmuSrGWOz+/jcLUE4N/21yBu3n0X+wa8bJ3NsWNvmNacLnyc2CQ==` (sha1 `5a0b7586e6a4561ff92026b4b5686b59b37bab09`, tarball SHA-256 `340d2cf340b329292b4f63d2684600a5b98ffa0d0824b87461728af509c1ce78`) | **APPROVE-WITH-CONDITIONS (§6)** |
| The other 8 platform packages (darwin, win32, android, linux musl) | recorded in the lockfile only | **Not reviewed.** Never installed on Linux glibc x64 or arm64 |
| `upgrade`, `migrate`, daemon/LSP, `--write`, plugins, `extends` of packages, `npx biome` | n/a | **NOT APPROVED** |

**Read this first.**

- **Like TypeScript 7, it is not one package.** `@biomejs/biome` lists 10 platform packages as
  `optionalDependencies`, so the lockfile holds 11 Biome entries. CI installs two packages, and an
  arm64 VM installs a different second package.
- **The work is done by a 92-100 MB stripped native executable.** It cannot be read as source.
  The trust in it rests on SLSA provenance and GitHub artifact attestations that tie it to a
  specific workflow run and commit (§2.2), plus a crate list that matches `Cargo.lock` (§3.5).
  It was not rebuilt.
- **2.6.9 is three days old.** It was published 2026-11-24T15:13:44Z, about 70 hours before
  this review. It is a large release: 113 commits and 300 files since 2.6.8, including
  "update rust crates (major)" and "refactor(core): path handling". Condition 0 (§6) adds an age
  gate.
- **`biome format --check` does not exist.** `biome format` checks only, unless `--write` or
  `--fix` is given (`crates/biome_cli/src/commands/mod.rs:444-450`). `biome ci` is the read-only
  lint-and-format command meant for CI (`mod.rs:476`); it has no write flag.

## 1. Trust signals

| Signal | Finding |
|---|---|
| Repo | `biomejs/biome`: created 2023-07-27 (a community fork of Rome, which is why `ROME-LICENSE-MIT` ships), 26,230 stars, 1,485 forks, 825 contributors (contributors API, anonymous included), last push 2026-11-26, not archived |
| Licence | npm `MIT OR Apache-2.0`. The package ships `LICENSE-MIT`, `LICENSE-APACHE` and `ROME-LICENSE-MIT`, and GitHub detects Apache-2.0 |
| npm package | Created 2023-08-17. 164 versions, nightlies and betas included. `latest` is 2.6.9, not deprecated. Releases in the 2.6 line come about weekly: 2.6.0 on 2026-10-21 through 2.6.8 on 2026-11-15 and 2.6.9 on 2026-11-24 |
| npm maintainers | `nhedger`, `dominionl`, `conaclos`, `ematipico` and `siketyan` (core team; `author` Emanuele Stoppa). These accounts no longer publish: 2.5.15 and 2.6.5 to 2.6.9 were published by `GitHub Actions <npm-oidc-no-reply@github.com>` (npm trusted publishing over OIDC). 2.0.0 and 1.9.4 were published by `dominionl` with provenance |
| Release process | `.github/workflows/release.yml` runs on push to `main` (changesets). Every action is pinned by commit SHA. The binaries are built in `build-binaries` and `build-binaries-gnu` on **Depot** runners (`depot-ubuntu-24.04-8` / `-arm-8`, inside `rust:1.98.0-bullseye@sha256:4730e387…`) with `actions/attest`. They are published from `publish-cli` on GitHub-hosted `ubuntu-24.04`, in environment `npm-publish`, which requires reviewers |
| Release run 45415715433 | Push to `main` at `cfef4254` ("ci: release (#13202)", authored by `github-actions[bot]`, GitHub-verified signature). Actor `dyc3`. The `npm-publish` deployment was **approved by `dyc3`**, the same person, so the reviewer gate can be one maintainer approving their own run |
| Tag | `@biomejs/biome@2.6.9` points to `cfef4254`, which equals `gitHead` in all three packages |
| Security process | No GitHub security advisories on the repo. No GHSA or OSV entry for npm `@biomejs/biome`, `@biomejs/cli-linux-x64` or `@biomejs/cli-linux-arm64` at 2.6.9 (§4) |

## 2. Version and release artifacts

### 2.1 Registry facts

| | `@biomejs/biome` | `@biomejs/cli-linux-x64` | `@biomejs/cli-linux-arm64` |
|---|---|---|---|
| Published | 2026-11-24T15:13:44.710Z | 2026-11-24T15:15:56.107Z | 2026-11-24T15:15:25.419Z |
| License | MIT OR Apache-2.0 | same | same |
| `dependencies` | none | none | none |
| `optionalDependencies` | 10 × `@biomejs/cli-<platform>` 2.6.9: linux-x64, linux-arm64, linux-x64-musl, linux-arm64-musl, darwin-x64, darwin-arm64, win32-x64, win32-arm64, android-x64, android-arm64 | none | none |
| `scripts` | **none** (no `scripts` key in the shipped `package.json`) | none | none |
| `bin` | `biome` → `bin/biome` | none | none |
| `os` / `cpu` / `libc` | n/a | `linux` / `x64` / `glibc` | `linux` / `arm64` / `glibc` |
| `engines.node` | `>=14.21.3` | same | same |
| `gitHead` | `cfef4254da12420b9c832ad4ba45e2f75f0f3f34` | same | same |
| Files / size | 19 files, tarball 134,151 B, unpacked 1,175,456 B | 3 files, tarball 35,536,247 B, unpacked 100,223,469 B | 3 files, tarball 34,027,322 B, unpacked 92,147,595 B |
| `dist.shasum` | `a0815bf6ea63992b4e446ed73533edc9c628ecfb` | `94cb8d6b1f3a5e89cc00a84a78d00414a5cc5e10` | `5a0b7586e6a4561ff92026b4b5686b59b37bab09` |
| `dist.tarball` | `https://registry.npmjs.org/@biomejs/biome/-/biome-2.6.9.tgz` | `https://registry.npmjs.org/@biomejs/cli-linux-x64/-/cli-linux-x64-2.6.9.tgz` | `https://registry.npmjs.org/@biomejs/cli-linux-arm64/-/cli-linux-arm64-2.6.9.tgz` |

**Integrity.** For all three tarballs, the recomputed sha512 and sha1 equal `dist.integrity` and
`dist.shasum`.

**Registry signatures.** Each package carries **two** `dist.signatures` entries, both with key id
`SHA256:DhQ8wR5APBvFHLF/+Tc+AYvPOdTpcIDqOhxsBHRwC7U`. All six verify with `openssl` over
`{name}@{version}:{integrity}` against that key from `registry.npmjs.org/-/npm/v1/keys`. The
negative control (same signature over `@biomejs/biome@2.6.8:…`) fails. Why there are two is not
known; both are valid.

### 2.2 Provenance and attestations

**npm provenance** is present for all three (`dist.attestations`, predicate
`https://slsa.dev/provenance/v1`), from `https://registry.npmjs.org/-/npm/v1/attestations/@biomejs%2f<pkg>@2.6.9`.

- **Subject.** Each SLSA statement names `pkg:npm/%40biomejs/<pkg>@2.6.9` with a sha512 equal to
  the recomputed tarball sha512 (hex `45e94204…4f40`, `b95aea4b…1c49`, `c7bdcea5…3609`).
- **Build definition.**
  - `buildType` `https://slsa-framework.github.io/github-actions-buildtypes/workflow/v1`;
  - workflow `.github/workflows/release.yml` at `refs/heads/main` in
    `https://github.com/biomejs/biome`;
  - `event_name` `push`, `repository_id` 671654508, `repository_owner_id` 140182603 (equal to
    the repo API's `id` and `owner.id`);
  - resolved dependency `gitCommit` `cfef4254…`;
  - builder `github-hosted`, invocation `actions/runs/45415715433/attempts/1`.
- **Signature.** The DSSE signature verifies (`openssl`) against the key in its Fulcio
  certificate. That certificate has:
  - issuer `sigstore-intermediate`;
  - validity 2026-11-24 15:11:04 to 15:21:04Z;
  - SAN `https://github.com/biomejs/biome/.github/workflows/release.yml@refs/heads/main`;
  - OIDC issuer `https://token.actions.githubusercontent.com`;
  - source digest `cfef4254…`;
  - environment claim `repo:biomejs/biome:environment:npm-publish`.

  It chains to the Sigstore Fulcio root in `sigstore/root-signing` `targets/trusted_root.json`
  when verified at the Rekor integration time (`openssl verify -attime`). It fails at today's
  date, as a 10-minute certificate should.
- **Rekor.** The SLSA entries are log indexes 4080904595, 4080929162 and 4080939792 (integrated
  2026-11-24T15:11:04Z to 15:12:36Z). Each Rekor body's `payloadHash` prefix equals the sha256
  of the attestation payload.
- **Negative control.** A one-byte change to the signed payload fails verification.
- **npm publish attestations.** The second attestation in each bundle verifies against npm's
  registry key.

**What the provenance proves.** The tarball was published by that workflow run, at that commit,
from the `npm-publish` environment. It does not prove how the binary was built: the binaries come
from Depot runners in the same run, through `actions/upload-artifact` and `download-artifact`.
Two further checks cover that:

- **GitHub artifact attestations.** `gh attestation verify <binary> --repo biomejs/biome`
  succeeds for both binaries: subject `biome-linux-x64` / `biome-linux-arm64`, source digest
  `cfef4254…`, signer workflow `release.yml@refs/heads/main`, the same run 45415715433, runner
  environment `self-hosted` (Depot). The negative control, a one-byte file, returns 404 (no
  attestation).
- **GitHub release.** Release `@biomejs/biome@2.6.9` ("Biome CLI v2.6.9", published
  2026-11-24T15:14:21Z by `github-actions[bot]`) lists asset digests equal to the binaries'
  SHA-256:
  - `biome-linux-x64` `sha256:5409e32eb17b47e0d1d9bbf213b749eba1f9c35d8b18fbd2ee55971157918a57`
    (100,221,880 B);
  - `biome-linux-arm64` `sha256:df2dc6a7c8c0d094512e96e03318154d7412d7b405bc34dcf09a4508357cfdee`
    (92,146,000 B).

  The release is **not immutable** (`immutable: false`), so the pin is the npm integrity, not the
  release.

## 3. Static audit

### 3.1 Install time

**Nothing runs at install.**

- None of the three packages has a `scripts` key, and none has `binding.gyp` or `.node` files.
- Tarball entries are regular files with mode 644, except two executables with mode 755:
  `package/bin/biome` and `package/biome` in each platform package.
- There are no symlinks, no setuid or setgid bits, and no absolute or `..` paths.
- The `@biomejs/biome` tarball holds 19 files:
  - `bin/biome`, the launcher;
  - `configuration_schema.json` (1.0 MB) and `manifest_schema.json`, both JSON Schema;
  - `package.json`;
  - three licences;
  - 12 README translations, which npm adds whatever `files` says.
- Each platform tarball holds `biome` (the ELF), `package.json` and `CHANGELOG.md`. The
  changelog says "No changes in this release" for every version.

The only install-time effect is the `.bin/biome` link. `--ignore-scripts` stays a condition: it
guards against lockfile drift, not against these packages.

### 3.2 The JS launcher, `bin/biome` (108 lines, read in full)

1. **`:5-18`, `isMusl()`: `execSync("ldd --version")`.** This runs `/bin/sh -c "ldd --version"`
   on every call on Linux, and `ldd` is found through `PATH`. If the output contains `musl`, the
   `-musl` package is chosen. If `ldd` is missing, the error text has no `musl` and the glibc
   package is chosen.
2. **`:43`, `env.BIOME_BINARY`: if set, it replaces the binary path entirely.** Any path given
   there is passed to `require.resolve` and executed. This is an environment-controlled
   arbitrary-executable switch.
3. **`:51-53`, `require.resolve(binPath)`.** This uses Node module resolution from
   `node_modules/@biomejs/biome/bin/`. It finds `node_modules/@biomejs/cli-linux-<arch>/biome`.
   If that is missing, it walks up to `node_modules` in parent directories and then the global
   folders (`NODE_PATH`, `~/.node_modules`, `~/.node_libraries`).
4. **`:51-67`, `spawnSync(…, { shell: false, stdio: "inherit" })`.** It passes the whole
   environment through, plus four variables: `BIOME_DISTRIBUTION=npm`, `JS_RUNTIME_VERSION`,
   `JS_RUNTIME_NAME`, and `NODE_PACKAGE_MANAGER` (taken from `npm_config_user_agent`).
5. **`:69-81`.** It maps the exit status, or 128 plus the signal number.

There is no network use, no file write and no `module.enableCompileCache()`. The launcher is not
needed: the platform binary can be called by path (condition 3), which removes points 1-3.

### 3.3 The native binary: capabilities

Both are `ELF 64-bit LSB pie executable`, dynamically linked against glibc, and stripped. The x64
build targets GNU/Linux 3.2.0 and the arm64 build 3.7.0. Version string `2.6.9`; built with
`rustc 1.100.0` (`/rustc/0ef1bc38…`), which matches `rust-toolchain.toml` `channel = "1.100.0"`.

**Dynamic imports of note** (x64, `nm -D`, 218 symbols):

- networking: `socket`, `connect`, `bind`, `listen`, `accept4`, `getaddrinfo`, `setsockopt`,
  `getsockopt`, `sendmsg`, `recvmsg`, `socketpair`;
- processes: `fork`, `execvp`, `posix_spawnp`, `pipe2`;
- file watching: `inotify_init1`, `inotify_add_watch`;
- `dlsym`.

So the binary *can* use the network and start processes. The source shows where each is used.

**Linked crates** (from panic paths in `strings`): 133 crate versions, **all present in
`Cargo.lock` at `cfef4254`**. The arm64 build is the same apart from `rand_core-0.6.4`. Notable
ones:

| Crate | Why it is there (source) | Reached by `lint` / `format` / `ci`? |
|---|---|---|
| `ureq` 3.5.2, `rustls` 0.23.46, `rustls-webpki`, `ring` 0.17.13, `self_update` 1.3.3, `http`, `httparse` | `crates/biome_cli/Cargo.toml:73,92`. The only non-test users are `crates/biome_cli/src/commands/upgrade.rs`, which fetches `https://biomejs.dev/api/versions/latest.txt` (`:18`, `:190-200`) and release assets through `https://api.github.com` (`:13`, `:153-188`) | **No.** Only `biome upgrade`, which refuses npm installs anyway (`upgrade.rs:37-40`) |
| `tokio` (net), Unix sockets | `crates/biome_cli/src/service/unix.rs`: the daemon socket (`:134`, `:163`, `:345`), and `spawn_daemon` re-executes itself as `__run_server` (`:170-200`) | **No.** Only `start`, `lsp-proxy` and `--use-server`. `main.rs:61-75` runs the workspace in-process otherwise |
| `boa_engine` 0.22.0 (a JavaScript engine) | the `js_plugin` feature, part of the `stable` feature set the CLI ships (`crates/biome_service/Cargo.toml` `stable = [… "js_plugin" …]`; `crates/biome_cli/Cargo.toml:58` `features = ["stable"]`) | **Only if `biome.json` lists `plugins`** (§3.4) |
| `notify`, `inotify` | the file watcher for daemon and LSP (`crates/biome_service/src/scanner/watcher.rs`) | No |
| `tower-lsp-server` | `lsp-proxy` | No |

**Network.** A grep of non-test source for `TcpStream`, `TcpListener`, `UdpSocket`,
`UnixStream`, `UnixListener`, `tokio::net`, `ToSocketAddrs`, `ureq::` and `reqwest` finds only
`upgrade.rs` (and a test `TcpListener` at `upgrade.rs:317,387`) and `service/unix.rs`.

- **No telemetry and no update check.** `strings` has no telemetry endpoint. Its "analytics" and
  "GoogleTagManager" hits are lint-rule text. The only update URL is the `upgrade.rs` one above.
- **The `$schema` URL is never fetched.** `https://biomejs.dev/schemas/<v>/schema.json` appears
  in config code only as a string to write or to parse a version from
  (`crates/biome_configuration/src/lib.rs:313`, `:555`).

**Process execution** (non-test `Command::new`):

| Call site | Command | Reached when |
|---|---|---|
| `crates/biome_fs/src/fs/os.rs:116`, `:136` | `git diff --name-only …` | only `--changed`, `--since` or `--staged` |
| `crates/biome_cli/src/execute/migrate/node.rs:8`, `:22`, `:32` | `node --eval "import('<specifier>')…"`, which **runs arbitrary JavaScript** from ESLint, Stylelint or Prettier configs | only `biome migrate …` |
| `upgrade.rs:71` | `brew upgrade biome` | only `biome upgrade` on a Homebrew install |
| `service/unix.rs:178` | itself, `__run_server` | only the daemon or LSP |

**Environment variables read by the binary** (bpaf `env(…)` and `env::var`):

- `BIOME_CONFIG_PATH`, which overrides config discovery (`cli_options.rs:27`);
- `BIOME_LOG_FILE`, `BIOME_LOG_PATH`, `BIOME_LOG_LEVEL`, `BIOME_LOG_KIND` and
  `BIOME_LOG_PREFIX_NAME` (`logging.rs:20-56`);
- `BIOME_THREADS`;
- `BIOME_WATCHER_KIND` and `BIOME_WATCHER_POLLING_INTERVAL`;
- `BIOME_BINARY`, used only to refuse `upgrade` (`upgrade.rs:55`);
- `TERM_PROGRAM` and `TERMINAL_EMULATOR`;
- XDG and `HOME`, through the `directories` crate.

**Writes outside the project.** Every run evaluates the `LogOptions` fallback
`biome_fs::ensure_cache_dir().join("biome-logs")` (`logging.rs:35-38`). `ensure_cache_dir`
(`crates/biome_fs/src/utils.rs:18-37`) calls `create_dir_all` on `$XDG_CACHE_HOME/biome` (or
`~/.cache/biome`) and falls back to the temp dir. So an empty directory is created there on every
run (inferred from the code, not run). Log files are written only by the daemon, or with
`--log-file`.

`lint`, `format` and `ci` without `--write`, `--fix` or `--unsafe` write nothing in the project.
`biome init` writes `biome.json`, and `format --write`, `lint --write` and `check --write` rewrite
sources.

### 3.4 Configuration: what a config can make it read, load or run

**Discovery reads outside the repository** (`crates/biome_service/src/configuration.rs:314-397`).
Without `--config-path`, Biome searches the working directory for `biome.json`, `biome.jsonc`,
`.biome.json` or `.biome.jsonc` (`crates/biome_fs/src/fs.rs:26-27`). If none is found, it walks
**up through every parent directory**. If still none is found, it reads the **user config
directory**: `$XDG_CONFIG_HOME/biome` or `~/.config/biome` (`fs.rs:300-312`, `configuration.rs:386-391`).

- Unless `root: true` is set, a config found higher up wins over defaults.
- `--config-path` (or `BIOME_CONFIG_PATH`) "disables the default configuration file resolution"
  (`cli_options.rs:22-30`) and loads that one file (`configuration.rs:337-342`, `load_user_config`).

**`.editorconfig`** is searched upward from the workspace root (`configuration.rs:498-536`). It is
used when `formatter.useEditorconfig` is true, and it is ignored when it sits above `biome.json`.

**`extends`** takes relative paths, `"//"`, or **installed package specifiers**. The specifiers
are resolved through `node_modules` with `biome_resolver`, the graph goes at most 10 levels deep
(`configuration.rs:643-770`), and only JSON is read. There is **no remote (URL) `extends`**.

**`plugins`** (schema `$defs/PluginConfiguration`; `crates/biome_plugin_loader/src/lib.rs:109-167`)
take a path or an installed package name:

- **`.grit` files** are GritQL patterns, matched against the syntax tree. They are pattern
  matching, not general code.
- **`.js` and `.ts` files, or a package whose `biome.manifest.json` lists JS rules, are executed as
  JavaScript in the embedded Boa engine** (`analyzer_js_plugin.rs`; `crates/biome_js_runtime/src/context.rs:59-80`).
  - The runtime registers AST, token, trivia, mutation and semantic classes, plus the module
    `@biomejs/runtime/plugin`.
  - Its module loader (`module_loader.rs:35-79`) resolves `import`s through `biome_resolver`
    relative to the plugin, or through `node_modules`, and reads those files.
  - No file, network or process API is exposed to the script. This was found by grep of
    `crates/biome_js_runtime/src`, and Boa is built with `default-features = false`.
  - Even so, a plugin is code chosen by whoever controls `biome.json` and `node_modules`, running
    inside the linter. Its limits are Boa's sandbox and the CPU.

**`vcs`.** With `vcs.useIgnoreFile` set, Biome reads `.gitignore`, `.git/info/exclude` and
`.ignore` files (the `ignore` crate's `GitignoreBuilder`, `crates/biome_service/src/settings.rs:1607`).
It runs `git` only for `--changed` and `--staged`.

**Symlinks** are followed during traversal, up to a depth of 3
(`crates/biome_fs/src/utils.rs:16`, `fs/os.rs:443-448`). So a symlink in the tree can make Biome
read a file outside the repository. It reads and reports; it does not send.

### 3.5 Obfuscation and binaries

- **The JS package** is plain text: one readable 108-line launcher, JSON Schemas, Markdown and
  licences. There is no minified or encoded content.
- **The platform packages** hold a stripped ELF, inspected through `file`, `strings` and `nm -D`
  only. Their crate list equals a subset of `Cargo.lock` at the tag, and their SHA-256 equals the
  attested release assets. That is evidence the binary was built from that tree. It is not proof:
  it was not rebuilt, and the GNU builds ran in a Depot runner container.

## 4. Dependencies and advisories

- **npm:**
  - No `dependencies`. The lockfile carries `@biomejs/biome` plus 10 optional
    `@biomejs/cli-*` entries; only the matching one is installed (npm honours `os`, `cpu` and
    `libc`).
  - OSV returns `{}` for npm `@biomejs/biome`, `@biomejs/cli-linux-x64` and
    `@biomejs/cli-linux-arm64` at 2.6.9.
  - GitHub `advisories?ecosystem=npm&affects=@biomejs/biome` returns 0, and the repo has 0
    security advisories.
- **Linked Rust crates** (OSV `querybatch`, 133 crate versions): two hits.
  - **RUSTSEC-2026-0543**, `chrono` 0.4.45: "chrono is unmaintained". This is informational, not
    a vulnerability.
  - **RUSTSEC-2026-0097 / GHSA-cq8v-f236-94qc**, `rand` 0.8.5: unsound only with a custom `log`
    logger together with `rand::rng()` and `thread_rng`. That is not a path an input file
    controls.

  Neither affects linting our own source. The release notes include "chore(deps): fix advisories"
  (#13266, #13364). `cargo audit` or `cargo-deny` was not run.

## 5. Use in CI and in the worker VM

```yaml
# Reviewed in docs/security/biome-review.md. Any change to the pin is a new review.
- run: npm ci --ignore-scripts --no-audit --no-fund
- run: node tools/verify/lockfile.ts   # typescript@6.0.3 + @biomejs/biome@2.6.9 + 10 optional cli-* @2.6.9; reviewed integrity
- run: npm audit signatures            # registry signatures and provenance of what was installed (npm built-in)
- run: ./node_modules/@biomejs/cli-linux-x64/biome ci --config-path=./biome.json --linter-enabled=true --formatter-enabled=true --assist-enabled=false
  env:
    XDG_CACHE_HOME: ${{ runner.temp }}/biome-cache
    XDG_CONFIG_HOME: ${{ runner.temp }}/biome-config
```

`biome ci` can be replaced by `biome lint --config-path=./biome.json` and
`biome format --config-path=./biome.json` (no `--write`).

`tools/verify/lockfile.ts` extends the existing check. It fails unless `packages` has exactly
these keys:

- `""` and `node_modules/typescript`;
- `node_modules/@biomejs/biome`;
- the 10 `node_modules/@biomejs/cli-*` entries, each at `2.6.9`, `optional: true`, with `resolved`
  under `https://registry.npmjs.org/@biomejs/`.

The three reviewed integrity values must match exactly. The other 8 are recorded, not reviewed,
and never installed on Linux glibc.

**Worker VM (no internet, Linux arm64).**

1. Copy two tarballs into the VM: `biomejs-biome-2.6.9.tgz` and
   `biomejs-cli-linux-arm64-2.6.9.tgz`.
2. Check their sha512 against this review.
3. Add them to npm's cache with `npm cache add <file>`.
4. Run `npm ci --offline --ignore-scripts`.
5. Call `./node_modules/@biomejs/cli-linux-arm64/biome` with the same flags and XDG variables.

Two points are not tested:

- npm may error on the 9 missing optional packages when offline. If it does, skip them with
  `--omit=optional` and keep only the needed package.
- The VM must use **glibc**. On a musl distribution (for example Alpine) the launcher and npm pick
  `@biomejs/cli-linux-arm64-musl`, which was not reviewed.

## 6. Conditions

0. **Age gate (recommended).** Adopt 2.6.9 no earlier than 7 days after publication, so not
   before 2026-12-01T15:14Z. On that day, re-check that it is not deprecated, that no 2.6.10
   carries a security fix, and that OSV and GHSA are still empty. The pin makes later changes
   visible; it does not protect the first adoption of a fresh release.
1. **Exact pin.** `"devDependencies": { "typescript": "6.0.3", "@biomejs/biome": "2.6.9" }`, with
   no range and no `dependencies`. `package-lock.json` is committed and carries the integrity
   values in §Verdicts. The lockfile check (§5) runs before anything else.
2. **Install.** `npm ci --ignore-scripts --no-audit --no-fund` (`--offline` in the VM). Never
   `npm install`, `npm update` or `npx`.
3. **Call the platform binary by path:** `./node_modules/@biomejs/cli-linux-x64/biome` in CI and
   `./node_modules/@biomejs/cli-linux-arm64/biome` in the VM. This skips the Node launcher with
   its `BIOME_BINARY` override, its shell `ldd` call and its parent-directory resolution. **Never
   `npx biome`:** if the local install is missing, `npx` treats non-TTY runs as `--yes` and
   downloads the unrelated npm package `biome` (0.3.3, maintainer `1egoman`, "manage environment
   variables").

   If `./node_modules/.bin/biome` is used instead, the job must assert that `BIOME_BINARY` and
   `NODE_PATH` are unset.
4. **Commands.** Only these three, always with `--config-path=./biome.json`:
   - `biome ci`;
   - `biome lint` without `--write`, `--fix`, `--unsafe` or `--suppress`;
   - `biome format` without `--write` or `--fix`.

   **Never** use any of these:
   - `upgrade` (network, self-replace);
   - `migrate` (runs `node` on arbitrary JS);
   - `start`, `stop`, `lsp-proxy`, `__run_server` or `--use-server` (daemon and socket);
   - `--changed`, `--staged` or `--since` (spawn `git`);
   - `init` (writes a file);
   - `--log-file` outside the job directory.

   No editor extension in the VM or in CI.
5. **`biome.json`.**
   - `"root": true`.
   - **No `plugins`** (neither GritQL nor JS; JS plugins run JavaScript in Boa).
   - **No `extends`**, or only a relative path inside the repo. No package specifiers.
   - `vcs.enabled: false`, or `vcs.useIgnoreFile` with only in-repo ignore files.
   - `formatter.useEditorconfig: false`, or an in-repo `.editorconfig` at the repo root.
   - `files.includes` limited to the repository's own source, tools and docs, with no
     `node_modules`.
   - `$schema` absent or set to `./node_modules/@biomejs/biome/configuration_schema.json`. Biome
     never fetches it, but an editor might.
   - No other `biome.json(c)` or `.biome.json(c)` anywhere in the tree.
   - `biome.json` sits under a protected path, like `tsconfig.json`, so a worker patch cannot
     change it without the owner.
   - The lockfile check also fails if `biome.json` contains `"plugins"` or a non-relative
     `"extends"`.
6. **Environment.**
   - Set `XDG_CACHE_HOME` and `XDG_CONFIG_HOME` to empty job-local directories, so the cache
     directory Biome creates and any user config stay inside the job.
   - Leave `BIOME_BINARY`, `BIOME_CONFIG_PATH`, `BIOME_LOG_*` and `NODE_PATH` unset.
   - No secrets in the job or the VM; `permissions: contents: read` in CI.
   - Do not check in symlinks that point outside the repository.
7. **Platforms.** Linux glibc x64 (CI) and Linux glibc arm64 (VM) only. **Never on a developer
   Mac** (that would be `@biomejs/cli-darwin-*`, not reviewed). Never at runtime: no application
   code or built artifact loads `@biomejs/*`.
8. **Scope.** This repository only.
9. **Re-review** on any version change, patch releases included, and on the triggers below.

## Residual risk

1. **A compromised maintainer or release pipeline.** Provenance shows the tarball came from
   `biomejs/biome`'s Release workflow at `cfef4254`. It does not show that the commit is benign.
   - Anyone who can merge to `main` and get the `npm-publish` environment approved can publish.
   - In run 45415715433 the actor `dyc3` approved their own deployment.
   - The publish job runs `pnpm install --frozen-lockfile` while it holds `id-token: write`, so a
     malicious dev dependency of Biome could act inside the publish job.
   - The binaries are built on Depot's runners, not GitHub-hosted ones.

   The pin, the integrity check and the age gate limit this to the reviewed artifact.
2. **The binary was not rebuilt or disassembled.** Its behaviour is inferred from the source at
   the tag and from its linked crates and imports. It is not proven, and the binary can use the
   network and spawn processes (§3.3).
3. **The code is large.** About 100 MB of native code runs with the job's permissions, in a job
   with no secrets, a read-only checkout and, in the VM, no network.
4. **A parser bug on crafted input** is a crash or a hang. The input is our own source, and the
   job timeout bounds it.
5. **Release cadence.** Biome releases about weekly, and each bump is a new review under
   condition 9. Staying on 2.6.9 longer is acceptable for a lint tool with no network path in use.

## Re-review if

- any version, integrity or lockfile entry changes, or a new `@biomejs/*` package appears;
- `biome.json` needs `plugins`, a package `extends`, `--changed`, the daemon or the LSP;
- the job gains a secret, a write token, or network in the VM;
- `@biomejs/biome` gains a lifecycle script, a dependency or a launcher change, or stops
  publishing through GitHub Actions OIDC with provenance;
- the VM moves to musl or another architecture, or someone wants it on a Mac;
- an advisory is published against `@biomejs/*`, Boa, or a crate on the lint or format path.

## Adjacent findings (outside this file, not changed)

- ADR 0002 allows "exactly one devDependency". Adding Biome needs an ADR change. Under it the
  installed set is three packages (typescript, @biomejs/biome, one cli-*), and the lockfile has
  13 package keys.
- The brief says `biome format --check`. That flag does not exist in 2.6.9; use `biome format`
  without `--write`, or `biome ci`.

## Could not verify

- **Nothing was run.** That `lint`, `format` and `ci` make no network call, create only
  `$XDG_CACHE_HOME/biome`, and never spawn a process is inferred from the source and the binary's
  imports, not observed (for example under `strace`).
- **Offline install.** That `npm ci --offline` works with 9 optional packages absent is not
  tested.
- **Signatures.** The Fulcio chain was verified with `openssl verify -partial_chain` against the
  trusted root fetched over HTTPS from GitHub. Rekor inclusion proofs and SCTs were not checked:
  only the entries' existence and payload hashes were. `npm audit signatures` and `cosign` were
  not run, because there is no installed tree. `gh attestation verify` did run and passed.
- **Two npm registry signatures** per package, under the same key id: both valid, cause unknown.
- **The source** was grepped, not read in full. The Boa sandbox was not audited beyond the
  registered globals. `cargo audit` and `cargo-deny` were not run.
- **Environment settings.** Whether `npm-publish` forbids self-review, and whether npm trusted
  publishing is exclusive (tokens disallowed) for `@biomejs`, are not visible from outside.
- **The worker VM's libc** is not recorded.

## Sources

- npm registry: `npm view @biomejs/biome@2.6.9 --json`, `npm view @biomejs/biome time`,
  `npm view @biomejs/cli-linux-{x64,arm64}@2.6.9 --json` and `… time`, `_npmUser` of 1.9.4,
  2.0.0, 2.5.15 and 2.6.5 to 2.6.9, `npm view biome`; `https://registry.npmjs.org/-/npm/v1/keys`;
  `https://registry.npmjs.org/-/npm/v1/attestations/@biomejs%2f{biome,cli-linux-x64,cli-linux-arm64}@2.6.9`.
- Tarballs: the three `dist.tarball` URLs above, fetched with `npm pack --ignore-scripts`,
  hashed and extracted.
- Sigstore: `sigstore/root-signing` `targets/trusted_root.json`; `https://rekor.sigstore.dev/api/v1/log/entries?logIndex=…`.
- GitHub:
  - `repos/biomejs/biome` (repo, contributors, `git/matching-refs/tags/@biomejs/biome@2.6`,
    `commits/cfef4254…`, `releases/tags/@biomejs/biome@2.6.9`);
  - `actions/runs/45415715433` and its `approvals`;
  - `environments`, `security-advisories`, `compare/8b032240…cfef4254`;
  - `gh attestation verify --repo biomejs/biome`;
  - the source tarball at `cfef4254` from codeload (`.github/workflows/release.yml`,
    `crates/biome_cli`, `biome_fs`, `biome_service`, `biome_plugin_loader`, `biome_js_runtime`,
    `Cargo.toml`, `Cargo.lock`, `rust-toolchain.toml`).
- Advisories: `https://api.osv.dev/v1/query`, `/v1/querybatch`, `/v1/vulns/<id>`; GitHub
  `advisories?ecosystem=npm&affects=@biomejs/biome`.
- The model review: `library-modular-monolith/docs/security/typescript-review.md`.
