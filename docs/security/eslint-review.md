---
title: "Security review: npm eslint 10.15.0 with typescript-eslint (8.74.0, and 8.72.2 as the cooled alternative) as a lint gate"
description: "Review under the third-party code rule of adding ESLint and typescript-eslint as devDependencies next to typescript 6.0.3, for a flat-config lint gate run only in CI (GitHub-hosted Linux x64, no secrets) and in the isolated worker VM (Linux arm64, as the checker account), never on a developer Mac and never at runtime. The tree is 96 lockfile entries (95 new packages), none with an install script, none native, all registry-signed; eslint's 421 files are byte-identical to its v10.15.0 tag, and the typescript-eslint packages carry SLSA provenance to commit dccfeb95. The costs are size and trust spread: 110 maintainer accounts, 55 single-maintainer entries, and 12 packages loaded on every run from one maintainer whose account was compromised on 2026-08-04. The flat config is executed JavaScript and ESLint 10 looks it up per linted directory, so the config must be pinned by path. Verdict: APPROVE-WITH-CONDITIONS; the reviewer's recommendation is the 14-day-cooled set, and the owner should weigh the zero-dependency alternative first. The owner decides."
type:     decision
date:     2026-11-27
updated:  2026-11-27
status:   proposed (reviewer recommendation; the owner decides)
recommended: ["eslint 10.15.0 + typescript-eslint 8.72.2 + typescript 6.0.3 (97 lockfile entries, every entry at least 14 days old on 2026-11-27T21:34Z): non-type-aware lint, CI and worker VM, with every condition in section 7"]
conditional: ["eslint 10.15.0 + typescript-eslint 8.74.0 + typescript 6.0.3 (96 entries): same conditions, but not before 2026-12-11T10:55Z, when its youngest entry (@eslint-community/regexpp 4.12.4) is 14 days old"]
rejected: ["type-aware linting (parserOptions.project, projectService, programs, *TypeChecked configs)", "eslint --init, --mcp, --inspect-config, --env-info", "--fix, --cache, --output-file, --suppress-*, --plugin, --parser, --format <package>", "TypeScript config files (jiti or unstable_native_nodejs_ts_config)", "any editor integration, the ESLint language server or @eslint/mcp", "running eslint on a developer Mac", "npx eslint"]
purpose:  "Lint src/ and tools/ with typescript-eslint's syntactic rules as an extra gate, next to G1/G2/G7"
status:   not chosen (owner, 2026-11-27, chose Biome); kept as the record of the comparison
updated:  updated by hand, 2026-11-27
---

# Security review: `eslint` and `typescript-eslint` as a lint gate

**Scope.** The repo's only approved dev dependency is `typescript` 6.0.3
(`docs/security/typescript-review.md`). This review asks whether ESLint 10.15.0 and
`typescript-eslint` may be added as more devDependencies, for one job: run `eslint` with a flat config
as a lint gate over the repo's TypeScript.

It would run in two places:

- GitHub Actions on GitHub-hosted Linux x64, with no secrets;
- the isolated worker VM (Linux arm64), as the `checker` account: read-only checkout, no network, no
  credentials (`docs/worker.md`).

It never runs on a developer Mac and never at application runtime. Installation is `npm ci --ignore-scripts`
from a committed lockfile with exact versions and integrity.

**Versions.** `eslint` `latest` is 10.15.0 (published 2026-11-13T21:33:34Z). The newest `typescript-eslint`
compatible with ESLint 10 and TypeScript 6.0.3 is 8.74.0 (`latest`, 2026-11-23T17:06:58Z). Its peer
range is `eslint: ^8.57.0 || ^9.0.0 || ^10.0.0` and `typescript: >=4.8.4 <6.1.0`. Because 8.74.0 is four
days old, the newest release that was at least 14 days old, 8.72.2 (2026-11-09), was also resolved and
checked (section 3.3).

**Method.**

1. A `package.json` with the three exact pins was resolved with
   `npm install --package-lock-only --ignore-scripts` (npm 11.6.2) in an empty scratch directory. That
   writes only `package-lock.json`.
2. The registry was queried read-only: `npm view`, plus the version documents, packuments and
   attestation bundles.
3. Tarballs were fetched without running anything:
   - `eslint`, `typescript-eslint`, seven of the ten `@typescript-eslint/*` packages and 23 transitive
     packages (32 in all) with `npm pack --ignore-scripts`;
   - then all 96 lockfile entries by their `resolved` URL;
   - then the 17 entries that differ in the cooled set.
4. For every tarball:
   - its sha512 was recomputed and compared with the lockfile `integrity` (sha1 with `dist.shasum` for 32 of them);
   - it was extracted with `tar` and read statically with `grep` and `file`.
5. The npm registry ECDSA signatures of `eslint` and the 11 typescript-eslint packages were checked with
   `openssl`, each with a negative control.
6. Every provenance attestation's subject digest was compared with the lockfile integrity.
7. `eslint`'s shipped files were compared with the git blobs at its tag through the GitHub API.
8. Advisories: `npm audit --package-lock-only`, OSV `querybatch` (the pinned versions, and any version of
   each name) and the GitHub advisory database.

**Nothing was installed and no package code was run**: no `node`, no `eslint`, no `npm install` without
`--package-lock-only`.

Paths below are inside the package (`package/` in the tarball). Line numbers are from the shipped files.

## Verdicts (recommendations; the owner decides)

| Component | Pin | Verdict |
|---|---|---|
| **Cooled set**: `eslint` 10.15.0, `typescript-eslint` 8.72.2, `typescript` 6.0.3 (97 entries) | `eslint` `sha512-+5Wg4p+ze3sG1WErYgUO/3H1IQIfFBymVUA0Fo/XTeBOLS6UQIUekpSJ8sdRkn7O7wjh84b55w/roqavH2aScg==`; `typescript-eslint` 8.72.2 `sha512-c/+AKMW1KB81r28Sp0AAdcyXj5dzNmAsZFcsrxKbZTKmcBK2xIwBR31dcSYSDu3bKmzXe8GKrSxO+eDQ401Uzg==`; the rest as resolved in `review-eslint-cooled/package-lock.json` | **APPROVE-WITH-CONDITIONS (section 7). Recommended if a linter is adopted** |
| **Latest set**: `eslint` 10.15.0, `typescript-eslint` 8.74.0, `typescript` 6.0.3 (96 entries) | `typescript-eslint` 8.74.0 `sha512-OsWQlsedt1ZpZXfZZMNK3m4SoQONFFcy4h/uRznsCeRfVuEic3gh4KGUs2pJJ5o0Jj0Jr7keUHQGN1Ns9aDw7Q==`; every entry is listed in section 3.2 | **APPROVE-WITH-CONDITIONS, from 2026-12-11T10:55Z** (the 14-day rule, condition 2) |
| Type-aware linting (`projectService`, `project`, `programs`, `*TypeChecked`) | n/a | **NOT APPROVED.** It loads `typescript/lib/tsserverlibrary` and builds a `ts.server.ProjectService` (section 4.6), which is outside the TypeScript review's approved scope |
| `--init`, `--mcp`, `--inspect-config`, `--env-info`; `npx eslint` | n/a | **NOT APPROVED.** The first three download and run unpinned `@latest` packages (section 4.2) |
| TypeScript config files (`eslint.config.ts`) | n/a | **NOT APPROVED.** They need `jiti` (not in the tree) or an `unstable_` flag |

**Read this first.**

- **This is not one more package; it is 95.** The lockfile has 96 entries: `typescript` plus 95 new ones.
  They come from 110 maintainer accounts, and 55 entries have a single maintainer.
- **The tree is clean today.** No entry has an install script. Nothing is native. All 96 integrity values
  match the tarballs. No pinned version has an advisory (npm audit: 0; OSV: 0).
- **One maintainer was compromised this year.** On 2026-08-04 the npm and GitHub account behind the
  `keyv` and `cacheable` families (`jaredwray`) was taken over. Trojanized releases were published,
  **with valid provenance**. Twelve entries in this tree belong to that maintainer, and ESLint loads all 12 on
  every run, even without `--cache` (section 4.7). The pinned versions are the last good ones before the
  compromise, and `eslint` itself excludes the bad `file-entry-cache` 11.1.6.
- **The config is code, and ESLint 10 looks for it next to every file.** `eslint.config.js` is imported
  with `import()`. ESLint 10 searches for it upward from **each linted file's directory**. So a worker
  patch that adds `src/x/eslint.config.js` gets that file executed by the lint step. In the VM the step
  runs as `checker`, which already runs the repo's own tests, so this adds no new class of risk there.
  It does add a new way to change or switch off the gate, and the conditions close it.
- **The latest set is too fresh.** One entry, `@eslint-community/regexpp` 4.12.4, was published two
  hours before this review. Fourteen more are under seven days old. The cooled set avoids that today.
- **The reviewer's recommendation before either set:** the owner should decide whether the gate is worth
  a 95-package surface at all. The alternative is a few syntactic rules written in `tools/verify/` on
  `ts.createSourceFile`, which the TypeScript review already approves, with zero new dependencies
  (ADR 0002). If the owner wants ESLint's rule set, the cooled set under section 7 is acceptable.

## 1. Trust signals

| Signal | Finding |
|---|---|
| `eslint/eslint` | Created 2013-06-29, MIT, 27,652 stars, 5,217 forks, not archived, last push 2026-11-26. OpenJS Foundation project |
| `eslint` on npm | Created 2013-07-04. `latest` 10.15.0, `maintenance` 9.39.5, `next` 10.0.0-rc.2. The 10.x line releases every two weeks (10.0.0 on 2026-02-06 to 10.15.0 on 2026-11-13) |
| `eslint` maintainers and publisher | npm maintainers `openjsfoundation` and `eslintbot`. Every 10.x release was published by `eslintbot` (`contact@eslint.org`) **without provenance**. The release commit `a2101d99` ("10.15.0", author "Jenkins") and the annotated tag `v10.15.0` are unsigned. The GitHub release `v10.15.0` is marked `immutable: true` |
| `typescript-eslint/typescript-eslint` | Created 2019-01-13, MIT, 16,476 stars, 3,088 forks, last push 2026-11-26 |
| `typescript-eslint` on npm | Created 2019-08-13. 144 stable versions, released weekly by a scheduled workflow (`.github/workflows/release.yml`, cron `0 17 * * 1`). `latest` 8.74.0, `canary` 8.74.1-alpha.7 |
| `typescript-eslint` maintainers and publisher | npm maintainers `jameshenry` and `bradzacher`. 8.74.0 and its ten `@typescript-eslint/*` packages were published by "GitHub Actions" through **npm trusted publishing (OIDC)**, with SLSA v1 provenance. The workflow was `.github/workflows/release.yml` on `refs/heads/main`, commit `dccfeb952ef6b16bf0f8438073eb6bceca581df3` (GitHub-verified signature), run `45223374112`, triggered by `schedule`. The tag `v8.74.0` points to the follow-up commit `5987e7c9` ("chore(release): publish 8.74.0", parent `dccfeb95`) |
| ESLint's own sub-packages | `@eslint/*` from `eslint/rewrite`, and `espree`, `eslint-scope`, `eslint-visitor-keys` from `eslint/js`. All are published by trusted publishing with provenance (release-please workflows) |
| Whole tree | 96 entries. 30 are published by trusted publishing, and 31 carry a provenance attestation (`eslint-visitor-keys` 3.4.3 has an older-format one). Token-published entries without provenance include `eslint` itself, `acorn`, `ajv`, `debug`, `cross-spawn`, `minimatch` 10.x and every `sindresorhus`, `gkz`, `@humanwhocodes`/`@humanfs` package |
| Single-maintainer entries | 55 of 96, among them `cross-spawn` (`satazor`), `ignore` (`kael`), `minimatch`, `isexe` and `which` (`isaacs`), `ts-api-utils` (`joshuakgoldberg`), `tinyglobby` (`superchupu`), `fdir` (`thecodrr`), the `@humanfs`/`@humanwhocodes` packages (`nzakas`) and all 12 `jaredwray` entries |
| Release age | 22 entries were published in the last 90 days. In the latest set, 15 were published in the 7 days before this review (section 3.3) |
| ESLint 10 and TypeScript 7 | `typescript-eslint/dist/index.js:41-53` throws when `ts.versionMajorMinor` is 7 or higher. Adopting it ties the repo to TypeScript 6.x until typescript-eslint supports 7. That is consistent with the TypeScript review's choice of 6.0.3 |

## 2. Version and release artifacts

### 2.1 Registry facts

| | `eslint` 10.15.0 | `typescript-eslint` 8.74.0 | `@typescript-eslint/eslint-plugin` 8.74.0 | `@typescript-eslint/parser` 8.74.0 |
|---|---|---|---|---|
| Published | 2026-11-13T21:33:34Z | 2026-11-23T17:06:58Z | 2026-11-23 | 2026-11-23 |
| Licence | MIT | MIT | MIT | MIT |
| Lifecycle scripts | none (repo dev scripts only; no `preinstall`, `install`, `postinstall` or `prepare`) | none | none | none |
| `bin` | `eslint` → `bin/eslint.js` | none | none | none |
| Peer dependencies | `jiti: *`, optional (not resolved) | `eslint`, `typescript` | `eslint`, `typescript`, `@typescript-eslint/parser` | `eslint`, `typescript` |
| Files / unpacked | 421 / 2,958,806 B | 13 / 42,700 B | 482 / 2,103,286 B | 7 / 16,724 B |
| `dist.shasum` | `dd29a7f78bc47cb7107a40acd3350f19c9089435` | `6ce1c8ac425ff21def8f3d3c4aceb030bf7e7af0` | `153c657b8c6b844986a25f7a7814c4a983f1512b` | `9e6f795443f596585acc289ad0846366e69fa1d6` |
| Tarball SHA-256 (computed) | `8cb5e45fb5b1174e4216d546b69d37c0ac5cb5d9ba8342946a04af1f59605edb` | `1225c332c466696daf2fea4623525bcc63310f079bd7ef10785d67e78048f674` | `d27683049b99b8a1154e92b5887d7fea721744b3fcde24ea39a18d9a2e02141f` | `997f0941372438f664dd76cbc91b5fe1eb305673694589b919dbc2c5007745a8` |
| Provenance | **none** | SLSA v1, `typescript-eslint/typescript-eslint` `release.yml` @ `dccfeb95` | same | same |

**Integrity.** All 96 tarballs of the latest set were downloaded. Each recomputed sha512 equals its lockfile
`integrity`, which equals the registry's `dist.integrity`. For the 32 packed with `npm pack`, the sha1 also
equals `dist.shasum`. The 17 tarballs that differ in the cooled set match their lockfile integrity too.

**Registry signatures.** The `dist.signatures` of `eslint` 10.15.0, `typescript-eslint` 8.74.0 and all ten
`@typescript-eslint/*` 8.74.0 packages verify with `openssl dgst -sha256 -verify` against npm's key
`SHA256:DhQ8wR5APBvFHLF/+Tc+AYvPOdTpcIDqOhxsBHRwC7U` from `registry.npmjs.org/-/npm/v1/keys`. The signed
message is `{name}@{version}:{integrity}`. In each case the negative control, with the integrity
altered, fails. All 96 entries carry a registry signature. The other 84 were not verified.

**Provenance.** For all 31 attested entries, the provenance statement's subject sha512 equals the lockfile
integrity, and the repository and workflow are the expected ones. The Sigstore certificate chain and the
Rekor inclusion were **not** verified cryptographically (no `npm audit signatures`, because nothing is
installed). One quirk: the registry answers `OK` instead of the bundle for the URL-encoded path
`@typescript-eslint%2feslint-plugin@8.74.0`, and returns the bundle for the unencoded path. **Provenance
is not a safety signal on its own:** the 2026-08-04 trojanized `cacheable` and `keyv` releases had valid
provenance, because the attacker pushed to the source repository and released through its own workflow
(OSV MAL-2026-11963 and the others in section 5).

### 2.2 Tags and source

- **`eslint` 10.15.0.** `gitHead` `a2101d992ab8a5d49ab7c960e9f5f67707530703` is the commit that the
  annotated tag `v10.15.0` (tag object `e0754075`) points to. The tree at that commit was fetched
  (`truncated: false`). **All 421 packaged files, `package.json` included, have the same git blob SHA-1 as
  the files at the tag.** ESLint ships its `lib/` as source, not as a build, so the code that runs is
  exactly what is in the repository at the tag.
- **`typescript-eslint` 8.74.0.** The packages ship `dist/`, compiled from TypeScript, so a blob comparison
  is not meaningful. The link to source is the SLSA provenance (commit `dccfeb95`, `release.yml`, run
  `45223374112`, `schedule`). `dist/` was grepped, not rebuilt.

## 3. The dependency tree

### 3.1 Shape

- **96 lockfile entries** (`lockfileVersion` 3): `typescript` plus 95 new ones. Four are nested
  duplicates: `eslint-visitor-keys` 3.4.3 under `@eslint-community/eslint-utils`, `ignore` 7.0.17 under
  `@typescript-eslint/eslint-plugin`, and `hookified` 2.2.0 under `qified`.
- **Install scripts.** `hasInstallScript` appears **0 times** in the lockfile. No registry version document
  has `preinstall`, `install` or `postinstall`. 14 entries declare `prepare` (for example `acorn`,
  `minimatch`, `ts-api-utils` and the `@humanfs` packages). npm runs `prepare` only for git and local
  directory dependencies, never for registry tarballs, and `--ignore-scripts` would stop it anyway.
- **Native code.** There are no `binding.gyp`, `.node`, `.wasm`, `.so`, `.dylib`, `.dll` or `.exe` files and
  no `os`/`cpu` fields. The tree is the same on Linux x64 and arm64, so one lockfile serves CI and the VM.
- **Tarball entries.** 2,579 files, all text: JS, `.d.ts`, JSON, Markdown and licences. There are no
  symlinks and no absolute or `..` paths. `flatted` also ships `python/flatted.py` and `php/flatted.php`,
  which are never loaded.
  - Executable bits: `bin/eslint.js`, `acorn`'s `bin/acorn`, `ajv`'s scripts, `esrecurse`, `semver`'s
    `bin/semver.js`, `which`'s `bin/node-which` and `typescript`'s `bin/tsc` and `bin/tsserver`.
  - `uri-js` 4.4.1 ships 46 files with mode 777. npm applies its own file mode on extraction, so this
    is cosmetic; it was not tested.
- **`.bin` links.** `eslint`, `acorn`, `semver`, `node-which`, `tsc` and `tsserver`.
- **Not in the tree.** `jiti`, which is needed for TypeScript config files; `@typescript/native`, which
  typescript-estree loads only for its experimental `tsgo` backend; `@eslint/js`, which holds ESLint's own
  `recommended` rule set and is no longer a dependency in ESLint 10; any `eslint-plugin-*`,
  `eslint-config-*` or `eslint-formatter-*` package.
- **Licences.** MIT 69, Apache-2.0 13, BSD-2-Clause 6, ISC 5, BlueOak-1.0.0 2 (`minimatch`,
  `@isaacs/nonrecursive-glob-match`), BSD-3-Clause 1 (`esquery`). All are permissive, and all allow use
  as a dev tool in an MIT repo.
- **Size.** About 40.6 MB unpacked, 24.3 MB of it `typescript`.

### 3.2 Every package (latest set)

`Maint.` is the number of npm maintainers of that version. `Publisher` is `_npmUser`; "GitHub Actions"
means npm trusted publishing. `Prov.` means a provenance attestation exists. No entry has an install script.

| # | Lockfile path (under `node_modules/`) | Version | Licence | Maint. | Publisher | Prov. | Published | Integrity (sha512) |
|---|---|---|---|---|---|---|---|---|
| 1 | `@cacheable/memory` | 2.2.0 | MIT | 1 | GitHub Actions | yes | 2026-06-27 | `sha512-CTLKqLItRCEixEAewD3/j9DB3/o96gpTPD4eJ1v+DGOlxZRZncRQkGYqqnAGCscYd6RNeXfGeiuCphsPtqyIfQ==` |
| 2 | `@cacheable/utils` | 2.5.0 | MIT | 1 | GitHub Actions | yes | 2026-06-27 | `sha512-buipgOVDkkPXNR5+xBpDw7Zk2n1EvU7qBJCNUcL7rhQ//kfpOXPAvQ511Os0vpLYJ1pZnvudNytkQt2hst3wqA==` |
| 3 | `@eslint-community/eslint-utils` | 4.10.1 | MIT | 2 | GitHub Actions | yes | 2026-07-22 | `sha512-cuadcxVFE8sDK6iWJbs8Sn0av2Nrh2QSGQhVlBW9AaAHqHwjWsZHT8LJ4hFGPh7ASBV2deFdM7H/DPjulmh8rg==` |
| 4 | `@eslint-community/eslint-utils > eslint-visitor-keys` | 3.4.3 | Apache-2.0 | 2 | eslintbot | yes | 2023-08-11 | `sha512-wpc+LXeiyiisxPlEkUzU6svyS1frIO3Mgxj1fdy7Pm8Ygzguax2N3Fa/D/ag1WqbOprdI+uY6wMUl8/a2G+iag==` |
| 5 | `@eslint-community/regexpp` | 4.12.4 | MIT | 2 | GitHub Actions | yes | 2026-11-27 | `sha512-1qH3WeISXHFS8P3QI0lntHlMrlfTh1OarxlRbPNDEkSCqoyXC3apBE7MDyRKOL8HpuW48aQtff30wvEFww/4ww==` |
| 6 | `@eslint/config-array` | 0.23.6 | Apache-2.0 | 2 | GitHub Actions | yes | 2026-11-13 | `sha512-WrTH7nioI9QPY4NZGnsywmecswJdgeq4BCM76qok9VgjTO29ZgUzUvcuJLVPYVQM4uDbaPBU0M33R9DIxI8X3w==` |
| 7 | `@eslint/config-helpers` | 0.7.0 | Apache-2.0 | 2 | GitHub Actions | yes | 2026-07-21 | `sha512-DObd/KKUsU+FaFv4PLxSRenpXfQWmPXXP3pPZ6/K1PCrMu2vQpMDMuQe/BqYeoLcz8ro0bVDF1RxOJgfVEdhUw==` |
| 8 | `@eslint/core` | 1.2.1 | Apache-2.0 | 2 | GitHub Actions | yes | 2026-04-08 | `sha512-MwcE1P+AZ4C6DWlpin/OmOA54mmIZ/+xZuJiQd4SyB29oAJjN30UW9wkKNptW2ctp4cEsvhlLY/CsQ1uoHDloQ==` |
| 9 | `@eslint/object-schema` | 3.0.5 | Apache-2.0 | 2 | GitHub Actions | yes | 2026-04-08 | `sha512-vqTaUEgxzm+YDSdElad6PiRoX4t8VGDjCtt05zn4nU810UIx/uNEV7/lZJ6KwFThKZOzOxzXy48da+No7HZaMw==` |
| 10 | `@eslint/plugin-kit` | 0.7.3 | Apache-2.0 | 2 | GitHub Actions | yes | 2026-09-03 | `sha512-IkO+/KEUvwbVpiURZg+P7zF74z5Jxe0UgJxVni+RtoHQ6IZieXaO02kmadomap/q+l6bc/jdPGGqTjhuZnuz1Q==` |
| 11 | `@humanfs/core` | 0.19.2 | Apache-2.0 | 1 | nzakas | no | 2026-04-17 | `sha512-UhXNm+CFMWcbChXywFwkmhqjs3PRCmcSa/hfBgLIb7oQ5HNb1wS0icWsGtSAUNgefHeI+eBrA8I1fxmbHsGdvA==` |
| 12 | `@humanfs/node` | 0.16.8 | Apache-2.0 | 1 | nzakas | no | 2026-04-17 | `sha512-gE1eQNZ3R++kTzFUpdGlpmy8kDZD/MLyHqDwqjkVQI0JMdI1D51sy1H958PNXYkM2rAac7e5/CnIKZrHtPh3BQ==` |
| 13 | `@humanfs/types` | 0.15.0 | Apache-2.0 | 1 | nzakas | no | 2024-09-09 | `sha512-ZZ1w0aoQkwuUuC7Yf+7sdeaNfqQiiLcSRbfI08oAxqLtpXQr9AIVX7Ay7HLDuiLYAaFPu8oBYNq/QIi9URHJ3Q==` |
| 14 | `@humanwhocodes/module-importer` | 1.0.1 | Apache-2.0 | 1 | nzakas | no | 2022-08-18 | `sha512-bxveV4V8v5Yb4ncFTT3rPSgZBOpCkjfK0y4oVVVJwIuDVBRMDXrPyXRL988i5ap9m9bnyEEjWfm5WkBmtffLfA==` |
| 15 | `@humanwhocodes/retry` | 0.4.3 | Apache-2.0 | 1 | nzakas | no | 2025-05-07 | `sha512-bV0Tgo9K4hfPCek+aMAn81RppFKv2ySDQeMoSZuvTASywNTnVJCArCZE2FWqpvIatKu7VMRLWlR1EazvVhDyhQ==` |
| 16 | `@isaacs/nonrecursive-glob-match` | 1.1.0 | BlueOak-1.0.0 | 1 | isaacs | no | 2026-11-05 | `sha512-GPm/Dbvk5RLmhRnxXIa7nTpK0xtl4E0wj0MslsuNiJ1FIROU+2+9lgUC/dgF7Ey4QCWhfEsgxilMRMCdHPfDfw==` |
| 17 | `@keyv/bigmap` | 1.3.1 | MIT | 1 | jaredwray | no | 2026-01-21 | `sha512-WbzE9sdmQtKy8vrNPa9BRnwZh5UF4s1KTmSK0KUVLo3eff5BlQNNWDnFOouNpKfPKDnms9xynJjsMYjMaT/aFQ==` |
| 18 | `@keyv/serialize` | 1.1.1 | MIT | 1 | jaredwray | no | 2025-09-10 | `sha512-dXn3FZhPv0US+7dtJsIi2R+c7qWYiReoEh5zUntWCf4oSpMNib8FDhSoed6m3QyZdx5hK7iLFkYk3rNxwt8vTA==` |
| 19 | `@types/esrecurse` | 4.3.1 | MIT | 1 | types | no | 2025-07-19 | `sha512-xJBAbDifo5hpffDBuHl0Y8ywswbiAp/Wi7Y/GtAgSlZyIABppyurxVueOPE8LUQOxdlgi6Zqce7uoEpqNTeiUw==` |
| 20 | `@types/estree` | 1.0.11 | MIT | 1 | types | no | 2026-11-25 | `sha512-YBdNe5JcjYR0sPhJW1QIeRCmI11YhYvaRuGCs9+WCeTTb+Yhb2BE2XMe5/wAqF10FK5g3+q1PDhQABfT7aX0gg==` |
| 21 | `@types/json-schema` | 7.0.15 | MIT | 1 | types | no | 2023-11-07 | `sha512-5+fP8P8MFNC+AyZCDxrB2pkZFPGzqQWUzpSeuuVLvm8VMcorNYavBqoFcxK8bQz4Qsbn4oUEEem4wDLfcysGHA==` |
| 22 | `@typescript-eslint/eslint-plugin` | 8.74.0 | MIT | 2 | GitHub Actions | yes | 2026-11-23 | `sha512-z3KXk1+Vm+d82ZRplOoC89ho4Rf1da5ju6sx8//92GnN532U62DGPjECXkkVqtYzIv0zoJlpO39SX2Z9tk6LVw==` |
| 23 | `@typescript-eslint/eslint-plugin > ignore` | 7.0.17 | MIT | 1 | kael | no | 2026-11-25 | `sha512-0c3zcBRlWmcKhcIQWckzkYncJRv5HHB8O32wO/FcWL8DDXWDJgiEF6SX9ThbTv5h/eZ+xJK+VvDjjQ+cQJhp3Q==` |
| 24 | `@typescript-eslint/parser` | 8.74.0 | MIT | 2 | GitHub Actions | yes | 2026-11-23 | `sha512-ecr8AYdig7avVkxaHdQvxHnIJ/mOyliO4Gv/uWF8q69vBew/z3sexqBwHUZX5Vql+Ns0w4sH6gBLkICGbOvJkA==` |
| 25 | `@typescript-eslint/project-service` | 8.74.0 | MIT | 2 | GitHub Actions | yes | 2026-11-23 | `sha512-z/mymuE+JlEeSFIv3Mo70EvgG1Zz74Hl0IDfExfXutARAP834bt+MppTD7mVAwmZO0GdxdOAi0jbTam749eH6g==` |
| 26 | `@typescript-eslint/scope-manager` | 8.74.0 | MIT | 2 | GitHub Actions | yes | 2026-11-23 | `sha512-kpOdpu4CpWN5U38ox3f727DwWRBtUAVhyUJtqTBYe5gf2wYoxac7PgKP14txrxN7ICVtcjlLdzjqfRgpSnDKvQ==` |
| 27 | `@typescript-eslint/tsconfig-utils` | 8.74.0 | MIT | 2 | GitHub Actions | yes | 2026-11-23 | `sha512-p07wAuaS6BjCYgOSXKJi4YhvTnAf7fiG37e9THcpnYaQEt2QiTTYZWKwUFNgeRiywiMudazhzgddAirZ0GgHtQ==` |
| 28 | `@typescript-eslint/type-utils` | 8.74.0 | MIT | 2 | GitHub Actions | yes | 2026-11-23 | `sha512-CV3Y3la8l3F9ANfxcfpgSSiQgJTe4IeLEoZV4O/gcW86Ugp8X6SKiQ0vm+QegXaRIbbDMokZZSF3A1CgiU/kPw==` |
| 29 | `@typescript-eslint/types` | 8.74.0 | MIT | 2 | GitHub Actions | yes | 2026-11-23 | `sha512-MpnMrJCVNpP1iVL8NiHkQZgQqIMBH5ewDGUPBh1pqQXwFtMFjsl1M03QcYPXmv6stCKEiF0PN7CGbU1ZbXFzEA==` |
| 30 | `@typescript-eslint/typescript-estree` | 8.74.0 | MIT | 2 | GitHub Actions | yes | 2026-11-23 | `sha512-wL348k6l92DNG+kPP5rVpKwNBoz7a3xRZy3TPKc1uymQttd7u7gcMv3eENmcuh4CjC4mO3FTM0DYstFXMyDLuw==` |
| 31 | `@typescript-eslint/utils` | 8.74.0 | MIT | 2 | GitHub Actions | yes | 2026-11-23 | `sha512-IpWXPxXXomzxyTcvjhZJexgdvtTR1TooLAPpuxzaGqQ8BHll1lf4Ysp/BTE/l0U5TJ+x1j7B4bEM8pLRrvY+XA==` |
| 32 | `@typescript-eslint/visitor-keys` | 8.74.0 | MIT | 2 | GitHub Actions | yes | 2026-11-23 | `sha512-XSZmOtMUbWCBIM+2BK134FyMFxmll1mW2mPLk/PSwYQYzGIPMgJAqL929U4qXVizLv7Xq5b7r41/o7Ombuwk0g==` |
| 33 | `acorn` | 8.19.0 | MIT | 3 | marijn | no | 2026-10-05 | `sha512-oJlA3XiRm7Cyk6qFD2Jn8ak9B7jSy0qy00ADO3+8dpT0LSjFihQYv4C02LFCSYJV3Q37xYwwRy5m+IpIiUzqWw==` |
| 34 | `acorn-jsx` | 5.3.2 | MIT | 3 | rreverser | no | 2021-07-09 | `sha512-rq9s+JNhf0IChjtDXxllJ7g41oZk5SlXtp0LHwyA5cejwn7vKmKp4pPri6YEePv2PU65sAsegbXtIinmDFDXgQ==` |
| 35 | `ajv` | 6.15.0 | MIT | 2 | esp | no | 2026-04-23 | `sha512-fgFx7Hfoq60ytK2c7DhnF8jIvzYgOMxfugjLOSMHjLIPgenqa7S7oaagATUq99mV6IYvN2tRmC0wnTYX6iPbMw==` |
| 36 | `balanced-match` | 4.0.4 | MIT | 1 | juliangruber | no | 2026-02-22 | `sha512-BLrgEcRTwX2o6gGxGOCNyMvGSp35YofuYzw9h1IMTRmKqttAZZVU67bdb9Pr2vUHA8+j3i2tJfjO6C6+4myGTA==` |
| 37 | `brace-expansion` | 5.1.0 | MIT | 2 | juliangruber | no | 2026-11-23 | `sha512-aa11Dv491GKnYqxaul3aRJ0szew7yMJMfZPnqD44NjGrZXoj62l41OEDDpdpC4eE2P88vBFfLuSyRhpG91NUvg==` |
| 38 | `cacheable` | 2.5.0 | MIT | 1 | GitHub Actions | yes | 2026-06-27 | `sha512-60cyAOytib/OzBw1JNSoSV/boK1AtHryDIjvVBk7XbN4ugfkM3+Sry7fEjNgPMGgOjuaZPAp8ruZ0Cxafwyq9g==` |
| 39 | `cross-spawn` | 7.0.6 | MIT | 1 | satazor | no | 2024-11-18 | `sha512-uV2QOWP2nWzsy2aMp8aRibhi9dlzF5Hgh5SHaB9OiTGEyDTiJJyx0uy51QXdyWbtAHNua4XJzUKca3OzKUd3vA==` |
| 40 | `debug` | 4.4.3 | MIT | 2 | qix | no | 2025-09-13 | `sha512-RGwwWnwQvkVfavKVt22FGLw+xYSdzARwm0ru6DhTVA3umU5hZc28V3kO4stgYryrTlLpuvgI9GiijltAjNbcqA==` |
| 41 | `deep-is` | 0.1.4 | MIT | 1 | thlorenz | no | 2021-09-04 | `sha512-oIPzksmTg4/MriiaYGO+okXDT7ztn/w3Eptv/+gSIdMdKsJo0u4CfYNFJPy+4SKMuCqGw2wxnA+URMg3t8a/bQ==` |
| 42 | `escape-string-regexp` | 4.0.0 | MIT | 1 | sindresorhus | no | 2020-04-23 | `sha512-TtpcNJ3XAzx3Gq8sWRzJaVajRs0uVxA2YAkdb1jm2YkPz4G6egUFAyA3n5vtEIZefPk5Wa4UXbKuS5fKkJWdgA==` |
| 43 | `eslint` | 10.15.0 | MIT | 2 | eslintbot | no | 2026-11-13 | `sha512-+5Wg4p+ze3sG1WErYgUO/3H1IQIfFBymVUA0Fo/XTeBOLS6UQIUekpSJ8sdRkn7O7wjh84b55w/roqavH2aScg==` |
| 44 | `eslint-scope` | 9.1.2 | BSD-2-Clause | 2 | GitHub Actions | yes | 2026-03-06 | `sha512-xS90H51cKw0jltxmvmHy2Iai1LIqrfbw57b79w/J7MfvDfkIkFZ+kj6zC3BjtUwh150HsSSdxXZcsuv72miDFQ==` |
| 45 | `eslint-visitor-keys` | 5.0.1 | Apache-2.0 | 2 | GitHub Actions | yes | 2026-02-20 | `sha512-tD40eHxA35h0PEIZNeIjkHoDR4YjjJp34biM0mDvplBe//mB+IHCqHDGV7pxF+7MklTvighcCPPZC7ynWyjdTA==` |
| 46 | `espree` | 11.2.0 | BSD-2-Clause | 2 | GitHub Actions | yes | 2026-03-06 | `sha512-7p3DrVEIopW1B1avAGLuCSh1jubc01H2JHc8B4qqGblmg5gI9yumBgACjWo4JlIc04ufug4xJ3SQI8HkS/Rgzw==` |
| 47 | `esquery` | 1.7.0 | BSD-3-Clause | 2 | michaelficarra | no | 2025-12-31 | `sha512-Ap6G0WQwcU/LHsvLwON1fAQX9Zp0A2Y6Y/cJBl9r/JbW90Zyg4/zbG6zzKa2OTALELarYHmKu0GhpM5EO+7T0g==` |
| 48 | `esrecurse` | 4.3.0 | BSD-2-Clause | 3 | michaelficarra | no | 2020-08-31 | `sha512-KmfKL3b6G+RXvP8N1vr3Tq1kL/oCFgn2NYXEtqP8/L3pKapUA4G8cFVaoF3SU323CD4XypR/ffioHmkti6/Tag==` |
| 49 | `estraverse` | 5.3.0 | BSD-2-Clause | 3 | michaelficarra | no | 2021-10-25 | `sha512-MMdARuVEQziNTeJD8DgMqmhwR11BRQ/cBP+pLtYdSTnf3MIO8fFeiINEbX36ZdNlfU/7A9f3gUw49B3oQsvwBA==` |
| 50 | `esutils` | 2.0.3 | BSD-2-Clause | 2 | michaelficarra | no | 2019-07-31 | `sha512-kVscqXk4OCp68SZ0dkgEKVi6/8ij300KBWTJq32P/dYeWTSwK41WyTxalN1eRmA5Z9UU/LX9D7FWSmV9SAYx6g==` |
| 51 | `fast-deep-equal` | 3.1.3 | MIT | 1 | esp | no | 2020-06-08 | `sha512-f3qQ9oQy9j2AhBe/H9VC91wLmKBCCU/gDOnKNAYG5hswO7BLKj09Hc5HYNz9cGI++xlpDCIgDaitVs03ATR84Q==` |
| 52 | `fast-json-stable-stringify` | 2.1.0 | MIT | 1 | esp | no | 2019-12-14 | `sha512-lhd/wF+Lk98HZoTCtlVraHtfh5XYijIjalXck7saUtuanSDyLMxnHhSXEDJqHxD7msR8D0uCmqlkwjCV8xvwHw==` |
| 53 | `fast-levenshtein` | 2.0.6 | MIT | 1 | hiddentao | no | 2016-12-27 | `sha512-DCXu6Ifhqcks7TZKY3Hxp3y6qphY5SJZmrWMDrKcERSOXWQdMhU9Ig/PYrzyw/ul9jOIyh0N4M0tbC5hodg8dw==` |
| 54 | `fdir` | 6.5.0 | MIT | 1 | thecodrr | no | 2025-08-14 | `sha512-tIbYtZbucOs0BRGqPJkshJUYdL+SDH7dVM8gjy+ERp3WAUjLEFJE+02kanyHtwjWOnwrKYBiwAmM0p4kLJAnXg==` |
| 55 | `file-entry-cache` | 11.1.5 | MIT | 1 | GitHub Actions | yes | 2026-06-27 | `sha512-+PFTHITI08JIGhnNpGNI8T8inUpgZfk3GNEqfT9R2zZV2iFXg3CvqzSl/uEhs7TSGujYRELEANyDvS8Fj7+S7Q==` |
| 56 | `find-up` | 5.0.0 | MIT | 1 | sindresorhus | no | 2020-08-11 | `sha512-78/PXT1wlLLDgTzDs7sjq9hzz0vXD+zn+7wypEe4fXQxCmdmqfGsEPQxmiCSQI3ajFV91bVSsvNtrJRiW6nGng==` |
| 57 | `flat-cache` | 6.1.23 | MIT | 1 | GitHub Actions | yes | 2026-06-27 | `sha512-f++BY9pTk+983xK1FLzlLpmM0i0z+jHmx3QESGkURMXujQZz1k5wzwX6hjnQ8goaD0B+sYnDK1yZ6MTyZfUaqA==` |
| 58 | `flatted` | 3.4.4 | ISC | 1 | webreflection | no | 2026-07-30 | `sha512-5+ybhBZANEJxaH3X5evAFatUxLfEHSr7n6kYJ+1Qd0mUqr4eu9gIf6GDbWHf8RJijHrjjO8G+la14SlL2SeS1Q==` |
| 59 | `glob-parent` | 6.0.2 | ISC | 5 | phated | no | 2021-09-29 | `sha512-XxwI8EOhVQgWp6iDL+3b0r86f4d6AX6zSU55HfB4ydCEuXLXc5FcYeOu+nnGftS4TEju/11rt4KJPTMgbfmv4A==` |
| 60 | `hashery` | 1.5.1 | MIT | 1 | jaredwray | no | 2026-03-21 | `sha512-iZyKG96/JwPz1N55vj2Ie2vXbhu440zfUfJvSwEqEbeLluk7NnapfGqa7LH0mOsnDxTF85Mx8/dyR6HfqcbmbQ==` |
| 61 | `hookified` | 1.15.1 | MIT | 1 | jaredwray | no | 2026-01-31 | `sha512-MvG/clsADq1GPM2KGo2nyfaWVyn9naPiXrqIe4jYjXNZQt238kWyOGrsyc/DmRAQ+Re6yeo6yX/yoNCG5KAEVg==` |
| 62 | `ignore` | 5.3.2 | MIT | 1 | kael | no | 2024-08-12 | `sha512-hsBTNUqQTDwkWtcdYI2i06Y/nUBEsNEDJKjWdigLvegy8kDuJAS8uRlpkkcQpyEXL0Z/pjDy5HBmMjRCJ2gq+g==` |
| 63 | `imurmurhash` | 0.1.4 | MIT | 1 | jensyt | no | 2013-08-24 | `sha512-JmXMZ6wuvDmLiHEml9ykzqO6lwFbof0GG4IkcGaENdCRDDmMVnny7s5HsIgHCbaq0w2MyPhDqkhTUgS2LU2PHA==` |
| 64 | `is-extglob` | 2.1.1 | MIT | 1 | jonschlinkert | no | 2016-12-11 | `sha512-SbKbANkN603Vi4jEZv49LeVJMn4yGwsbzZworEoyEiutsN3nJYdbO36zfhGJ6QEDpOZIFkDtnq5JRxmvl3jsoQ==` |
| 65 | `is-glob` | 4.0.3 | MIT | 3 | phated | no | 2021-09-29 | `sha512-xelSayHH36ZgE7ZWhli7pW34hNbNl8Ojv5KVmkJD4hBdD3th8Tfk9vYasLM+mXWOZhFkgZfxhLSnrwRr4elSSg==` |
| 66 | `isexe` | 2.0.0 | ISC | 1 | isaacs | no | 2017-03-23 | `sha512-RHxMLp9lnKHGHRng9QFhRCMbYAcVpn69smSGcq3f36xjgVVWThj4qqLbTLlq7Ssj8B+fIQ1EuCEGI2lKsyQeIw==` |
| 67 | `json-schema-traverse` | 0.4.1 | MIT | 1 | esp | no | 2018-06-10 | `sha512-xbbCH5dCYU5T8LcEhhuh7HJ88HXuW3qsI3Y0zOZFKfZEHcpWiHU/Jxzk629Brsab/mMiHQti9wMP+845RPe3Vg==` |
| 68 | `json-stable-stringify-without-jsonify` | 1.0.1 | MIT | 1 | samn | no | 2016-12-15 | `sha512-Bdboy+l7tA3OGW6FjyFHWkP5LuByj1Tk33Ljyq0axyzdk9//JSi2u3fP1QSmd1KNwq6VOKYGlAu87CisVir6Pw==` |
| 69 | `keyv` | 5.6.0 | MIT | 2 | jaredwray | no | 2026-01-21 | `sha512-CYDD3SOtsHtyXeEORYRx2qBtpDJFjRTGXUtmNEMGyzYOKj1TE3tycdlho7kA1Ufx9OYWZzg52QFBGALTirzDSw==` |
| 70 | `levn` | 0.4.1 | MIT | 1 | gkz | no | 2020-04-04 | `sha512-+bT2uH4E5LGE7h/n3evcS/sQlJXCpIp6ym8OWJ5eV6+67Dsql/LaaT7qJBAt2rzfoa/5QBGBhxDix1dMt2kQKQ==` |
| 71 | `locate-path` | 6.0.0 | MIT | 1 | sindresorhus | no | 2020-08-10 | `sha512-iPZK6eYjbxRu3uB4/WZ3EsEIMJFMqAoopl3R+zuq0UjcAm/MO6KCweDgPfP3elTztoKP3KtnVHxTn2NHBSDVUw==` |
| 72 | `minimatch` | 11.0.9 | BlueOak-1.0.0 | 1 | GitHub Actions | yes | 2026-11-16 | `sha512-KCFkfyjqerNlSstjlhIGNXIKZGA/6O4V4RlhZ+Dsr621SPPw0mzlypE9D9ZOoPiVefHID+j7/XuMMlqfD/F60Q==` |
| 73 | `ms` | 2.1.3 | MIT | 55 | styfle | no | 2020-12-08 | `sha512-6FlzubTLZG3J2a/NVCAleEhjzq5oxgHyaCU9yYXvcLsvoVaHJq/s5xXI6/XXP6tz7R9xAOtHnSO/tXtF3WRTlA==` |
| 74 | `natural-compare` | 1.4.0 | MIT | 1 | megawac | no | 2016-07-22 | `sha512-OWND8ei3VtNC9h7V60qff3SVobHr996CTwgxubgyQYEpg290h9J0buyECNNJexkFm5sOajh5G116RYA1c8ZMSw==` |
| 75 | `optionator` | 0.9.4 | MIT | 1 | gkz | no | 2024-04-26 | `sha512-6IpQ7mKUxRcZNLIObR0hz7lxsapSSIYNZJwXPGeF0mTVqGKFIXj1DQcMoT22S3ROcLyY/rz0PWaWZ9ayWmad9g==` |
| 76 | `p-limit` | 3.1.0 | MIT | 1 | sindresorhus | no | 2020-11-25 | `sha512-TYOanM3wGwNGsZN2cVTYPArw454xnXj5qmWF1bEoAc4+cU/ol7GVh7odevjp1FNHduHc3KZMcFduxU5Xc6uJRQ==` |
| 77 | `p-locate` | 5.0.0 | MIT | 1 | sindresorhus | no | 2020-08-10 | `sha512-LaNjtRWUBY++zB5nE/NwcaoMylSPk+S+ZHNB1TzdbMJMny6dynpAGt7X/tl/QYq3TIeE6nxHppbo2LGymrG5Pw==` |
| 78 | `path-exists` | 4.0.0 | MIT | 1 | sindresorhus | no | 2019-04-04 | `sha512-ak9Qy5Q7jYb2Wwcey5Fpvg2KoAc/ZIhLSLOSBmRmygPsGwkVVt0fZa0qrtMz+m6tJTAHfZQ8FnmB4MG4LWy7/w==` |
| 79 | `path-key` | 3.1.1 | MIT | 1 | sindresorhus | no | 2019-11-22 | `sha512-ojmeN0qd+y0jszEtoY48r0Peq5dwMEkIlCOu6Q5f41lfkswXuKtYrhgoTpLnyIcHm24Uhqx+5Tqm2InSwLhE6Q==` |
| 80 | `picomatch` | 4.0.7 | MIT | 4 | doowb | no | 2026-08-24 | `sha512-qcJu88Q2IWqJsDD529JKMdwGm/dvInW4HvQnRwiH9JtihJvzGOscDtHE3x1pBKeUOTysQ8kVmLnJ2kJu7yhcGA==` |
| 81 | `prelude-ls` | 1.2.1 | MIT | 1 | gkz | no | 2020-04-02 | `sha512-vkcDPrRZo1QZLbn5RLGPpg/WmIQ65qoWWhcGKf/b5eplkkarX0m9z8ppCat4mlOqUsWpyNuYgO3VRyrYHSzX5g==` |
| 82 | `punycode` | 2.3.1 | MIT | 2 | google-wombot | no | 2023-10-30 | `sha512-vYt7UD1U9Wg6138shLtLOvdAu+8DsC/ilFtEVHcH+wydcSpNE20AfSOduf6MkRFahL5FY7X1oU7nKVZFtfq8Fg==` |
| 83 | `qified` | 0.10.1 | MIT | 1 | jaredwray | no | 2026-04-24 | `sha512-+Owyggi9IxT1ePKGafcI87ubSmxol6smwJ+RAHDQlx9+9cPwFWDiKFFCPuWhr9ignlGpZ9vDQLw67N4dcTVFEA==` |
| 84 | `qified > hookified` | 2.2.0 | MIT | 1 | jaredwray | no | 2026-04-26 | `sha512-p/LgFzRN5FeoD3DLS6bkUapeye6E4SI6yJs6KetENd18S+FBthqYq2amJUWpt5z0EQwwHemidjY5OqJGEKm5uA==` |
| 85 | `semver` | 7.8.6 | ISC | 4 | GitHub Actions | yes | 2026-11-02 | `sha512-9lpSSU4Mly3mrtruwLs1eLK6+gzbzqeBFwRNjIjE+9LuDpWdYctrQlQ3ej1Ilgi7gknpsTRnPoLP8DpCHqHIJw==` |
| 86 | `shebang-command` | 2.0.0 | MIT | 1 | kevva | no | 2019-09-06 | `sha512-kHxr2zZpYtdmrN1qDjrrX/Z1rR1kG8Dx+gkpK1G4eXmvXswmcE1hTWBWYUzlraYw1/yZp6YuDY77YtvbN0dmDA==` |
| 87 | `shebang-regex` | 3.0.0 | MIT | 1 | sindresorhus | no | 2019-04-27 | `sha512-7++dFhtcx3353uBaq8DDR4NuxBetBzC7ZQOhmTQInHEd6bSrXdiEyzCvG07Z44UYdLShWUyXt5M/yhz8ekcb1A==` |
| 88 | `tinyglobby` | 0.2.17 | MIT | 1 | GitHub Actions | yes | 2026-05-30 | `sha512-wXR/dYpcqKmfWpEdZjiKJOwCNFndD0DMnrW/cYjVGttEkBfVgcLFHoNrlj47mjOVic9yyNu65alsgF4NQyTa2g==` |
| 89 | `ts-api-utils` | 2.5.0 | MIT | 1 | GitHub Actions | yes | 2026-03-19 | `sha512-OJ/ibxhPlqrMM0UiNHJ/0CKQkoKF243/AEmplt3qpRgkW8VG7IfOS41h7V8TjITqdByHzrjcS/2si+y4lIh8NA==` |
| 90 | `type-check` | 0.4.0 | MIT | 1 | gkz | no | 2020-04-03 | `sha512-XleUoc9uwGXqjWwXaUTZAmzMcFZ5858QA2vvx1Ur5xIcixXIP+8LnFDgRplU30us6teqdlskFfu+ae4K79Ooew==` |
| 91 | `typescript` | 6.0.3 | Apache-2.0 | 6 | typescript-bot | no |  | `sha512-y2TvuxSZPDyQakkFRPZHKFm+KKVqIisdg9/CZwm9ftvKXLP8NRWj38/ODjNbr43SsoXqNuAisEf1GdCxqWcdBw==` |
| 92 | `typescript-eslint` | 8.74.0 | MIT | 2 | GitHub Actions | yes | 2026-11-23 | `sha512-OsWQlsedt1ZpZXfZZMNK3m4SoQONFFcy4h/uRznsCeRfVuEic3gh4KGUs2pJJ5o0Jj0Jr7keUHQGN1Ns9aDw7Q==` |
| 93 | `uri-js` | 4.4.1 | BSD-2-Clause | 1 | garycourt | no | 2021-01-10 | `sha512-7rKUyy33Q1yc98pQ1DAmLtwX109F7TIfWlW1Ydo8Wl1ii1SeHieeh0HHfPeL2fMXK6z0s8ecKs9frCuLJvndBg==` |
| 94 | `which` | 2.0.2 | ISC | 1 | isaacs | no | 2019-11-18 | `sha512-BLI3Tl1TW3Pvl70l3yq3Y64i+awpwXqsGBYWkkqMtnbXgrMD+yj7rhW0kuEDxzJaYXGjEW5ogapKNMEKNMjibA==` |
| 95 | `word-wrap` | 1.2.5 | MIT | 2 | jonschlinkert | no | 2023-07-22 | `sha512-BN22B5eaMMI9UMtjrGd5g5eCYPpCPDUy0FJXbYsaT5zYxjFOckS53SQDE3pWkVoWpHXVb3BrYcEN4Twa55B5cA==` |
| 96 | `yocto-queue` | 0.1.0 | MIT | 1 | sindresorhus | no | 2020-11-24 | `sha512-rVksvsnNCdJ/ohGc6xgPwyN8eheCxsiLM8mxuE/t/mOVqJewPuO1miLpTHQiRgTKCLexL4MeAFVagts7HmNZ2Q==` |

### 3.3 Release age, and the cooled set

These entries in the latest set were published in the 7 days before this review (2026-11-27T12:54Z):

| Entry | Published | Note |
|---|---|---|
| `@eslint-community/regexpp` 4.12.4 | 2026-11-27T10:54:57Z | **two hours old**; trusted publishing, provenance to `eslint-community/regexpp` `ci.yml` @ `85e5eb27` |
| `ignore` 7.0.17 (nested) | 2026-11-25T10:30Z | token-published, single maintainer `kael`, no provenance |
| `@types/estree` 1.0.11 | 2026-11-25T04:05Z | DefinitelyTyped `types` account |
| `typescript-eslint` and its ten `@typescript-eslint/*` packages, 8.74.0 | 2026-11-23T17:06Z to 17:10Z | provenance, scheduled release |
| `brace-expansion` 5.1.0 | 2026-11-23T15:56Z | token-published, no provenance |

Malicious releases are usually found and unpublished within hours or days: the `debug` 4.4.2 case
(2025-09-08) and the `cacheable`/`keyv` case (2026-08-04) in section 5 were both reported the same day.
A 14-day minimum age is therefore a cheap control. The latest set meets it from **2026-12-11T10:55Z**.

**The cooled set** was resolved with the same command plus `--before=2026-11-13T22:00:00Z`, pinning
`typescript-eslint` 8.72.2 (2026-11-09; same peer range `typescript >=4.8.4 <6.1.0`). The result:

- **97 entries.** 17 differ from the latest set:
  - `typescript-eslint` and the ten `@typescript-eslint/*` packages at 8.72.2;
  - `@eslint-community/regexpp` 4.12.3;
  - `@types/estree` 1.0.10;
  - the nested `ignore` 7.0.14;
  - `brace-expansion` 5.0.13;
  - `minimatch` 11.0.8;
  - a new nested `minimatch` 10.2.6 under `@typescript-eslint/typescript-estree`.
- **The youngest entry** is `eslint` 10.15.0 itself, which reaches 14 days at 2026-11-27T21:33:34Z.
- **Checks.** The 17 differing tarballs were downloaded. Each matches its lockfile integrity, and the
  capability grep of section 4 is clean on them. The lockfile has no `hasInstallScript`.
- **Not repeated.** Their registry signatures and provenance subjects were not checked individually.
  `typescript-eslint` 8.72.2 and `regexpp` 4.12.3 have provenance; `minimatch` 10.2.6 has none.

## 4. Static audit

### 4.1 Install time

Nothing runs at install (section 3.1). The only effects of `npm ci --ignore-scripts` are the files and the
six `.bin` links. `--ignore-scripts` stays a condition: it protects against a later lockfile change,
not against these packages.

### 4.2 Capabilities in the whole tree

All 2,579 files of the 96 tarballs were grepped for `child_process`, `net`, `http`, `https`, `http2`, `tls`,
`dgram`, `dns`, `vm`, `inspector`, `fetch(`, `XMLHttpRequest`, `WebSocket`, `new Function(` and
`homedir(`. Outside `typescript` (already reviewed), the only hits are these:

| Hit | What it is |
|---|---|
| `cross-spawn/index.js` | `child_process` wrapper, used by `eslint` in exactly the places below |
| `eslint/lib/rules/no-mixed-requires.js:100` | the string `"child_process"` in a list of built-in module names |
| `ajv/lib/compile/index.js:125` (and its bundles) | `new Function(...)`: ajv compiles each rule's option schema to JavaScript. The schema text comes from rule code that is already loaded (section 4.4) |
| `@typescript-eslint/scope-manager/dist/lib/dom.js`, `webworker.js` | type-library tables that contain the names `fetch` and `WebSocket` as globals |

**`eslint` starts processes or downloads code only on these command-line flags:**

| Flag | Code | Effect |
|---|---|---|
| `--init` | `bin/eslint.js:169-175` | `npm init @eslint/config@latest`: downloads and runs an unpinned package |
| `--mcp` | `bin/eslint.js:181-185` | `npx @eslint/mcp@latest`: downloads and runs an unpinned package |
| `--inspect-config` | `lib/cli.js:262-280` | `npx @eslint/config-inspector@latest`: downloads and runs an unpinned package |
| `--env-info` | `lib/shared/runtime-info.js:46-130` | runs `npm ls` and `npm bin`, local commands only |

Under `--ignore-scripts` none of these flags is ever needed, and in the VM the first three fail for lack
of network. They are still forbidden by condition 4, because in CI they would fetch `@latest` code.

The rest:

- **Worker threads.** `lib/eslint/eslint.js:17`, `:471-489` uses `worker_threads` only with
  `--concurrency` (default `off`). Workers share `process.env` (`SHARE_ENV`).
- **Network.** There is none: no package in the tree opens a socket or makes an HTTP request.

### 4.3 The flat config is executed JavaScript

- **Loading.** `lib/config/config-loader.js:185` loads the config with `await import(fileURL.href)`. The
  file names it looks for are `eslint.config.{js,mjs,cjs,ts,mts,cts}` (`:43-50`).
- **TypeScript configs** go through `jiti` (`:142-169`, `:512`), which is not in the tree, unless
  `--flag unstable_native_nodejs_ts_config` is set (`:247-260`, `lib/shared/flags.js:31-34`).
- **Lookup is per directory.** In ESLint 10, `ConfigLoader.loadConfigArrayForDirectory`
  (`config-loader.js:425-440`) resolves the config for **each linted file's directory**.
  `locateConfigFileToUse` (`:532-560`) then runs `find-up` from there towards the filesystem root.
  Two consequences:
  1. A `src/any/dir/eslint.config.js` added by a patch is found and **imported, and so executed**, for the
     files under it. It can also replace the rule set for those files with an empty one.
  2. With no config in the repository, `find-up` keeps going above the checkout, for example to
     `/home/runner/work/` in CI.
- **What turns the search off.** Passing `--config <path>` sets `useConfigFile` to a string, and then
  there is no search at all (`:541-544`).

**What that means when an AI worker can edit the repo (Claude's reading of the threat model).**

- **The VM.** The lint step would run there as `checker`, the same account that runs the repo's tests, and
  tests are executed JavaScript too. So running a worker-written config adds no new class of execution in
  the VM: `checker` already cannot read credentials, reach the network or write the checkout
  (`docs/worker.md`, "Verified").
- **CI.** Workflows that run `npm test` already execute repo code, so the same reasoning holds there,
  provided the job has no secrets and a read-only token. This is an inference from `package.json`'s
  `test` script; there are no workflows in the repo yet to check.
- **What does change is the gate's integrity.** Without the conditions, a patch could switch the gate off
  in three ways, and none of them would show up as a failure:
  - a nested config with no rules;
  - an `/* eslint-disable */` comment;
  - an edit to the root config.

  Conditions 5 and 6 make each of the three impossible or visible.

### 4.4 Other code that ESLint loads by name

| Path | Code | Risk | Closed by |
|---|---|---|---|
| `--plugin <name>` | `lib/shared/translate-cli-options.js:30-50`: `ModuleImporter.import("eslint-plugin-<name>")` | any package in `node_modules` | condition 4 |
| `--parser <name>` | `translate-cli-options.js:146` | same | condition 4 |
| `--format <name>`, **and the default** | `lib/eslint/eslint.js:1235-1273`: a name with `/` is imported as a path; otherwise `eslint-formatter-<name>` is resolved from `cwd` **before** the built-in. The default is `stylish` (`lib/options.js:222-226`), so a plain run first looks for `node_modules/eslint-formatter-stylish` (and in parent directories) | a planted `eslint-formatter-stylish` runs on every lint | `npm ci` empties `node_modules`, and condition 6 checks that the tree has no `node_modules/` and that the lockfile has no such package |
| `ESLINT_FLAGS` env | `lib/eslint/eslint-helpers.js:1329-1333` | can switch on `unstable_native_nodejs_ts_config` | condition 7 |
| `@humanwhocodes/module-importer` | `src/module-importer.cjs:76-78`: `import(specifier)` | the loader behind the two flags above | condition 4 |
| `typescript-estree` native backend | `dist/nativeParserRegistry.js:22`: `require('./native')`, which loads `@typescript/native` | only with `EXPERIMENTAL_backend: 'tsgo'` or `TYPESCRIPT_ESLINT_EXPERIMENTAL_BACKEND=tsgo`; the package is not in the tree | conditions 5 and 7 |

### 4.5 Files read and written

**Reads.** The linted files, the config, `package.json` files met by `find-up` and module resolution, and
`tsconfig.json` only with type-aware options. ESLint reads outside the project only through the upward
config search, which `--config` turns off.

**Writes.** None on a plain run, apart from Node's compile cache: `bin/eslint.js:15` and
`lib/eslint/worker.js:13` call `module.enableCompileCache()`. That writes to `os.tmpdir()/node-compile-cache`
unless `NODE_DISABLE_COMPILE_CACHE=1`, the same finding as in the TypeScript review. Everything else that
writes is behind a flag:

| Flag | What it writes | Code |
|---|---|---|
| `--fix` | the source files | `lib/eslint/eslint.js:823` |
| `--output-file` | a report file | `lib/cli.js:132-133` |
| `--cache` | `.eslintcache` | `file-entry-cache` |
| `--suppress-all`, `--suppress-rule`, `--prune-suppressions` | `eslint-suppressions.json` | `lib/services/suppressions-service.js:240` |

In the VM the checkout is read-only, so these would fail. In CI they are forbidden (condition 4).

### 4.6 Use of `typescript`

- **The no-project path.** `typescript-eslint` without `project`, `projectService` or `programs` parses each
  file with `ts.createSourceFile` (`typescript-estree/dist/parser.js:158-161` → `createNoProgram`, and
  `:183` for `parse`). That is inside the TypeScript review's approved calls (its condition 6.5).
- **Exception: `--fix` in CI.** Under `--fix`, when `process.env.CI` is `true` (`inferSingleRun.js`), a file
  parsed more than once goes through `createIsolatedProgram` (`parser.js:262-271`), which is a
  `ts.createProgram`. `--fix` is forbidden anyway.
- **Type-aware options.** `projectService` (or `TYPESCRIPT_ESLINT_PROJECT_SERVICE=true` together with
  `project`, `createParseSettings.js:152-158`) loads `typescript/lib/tsserverlibrary` and builds a
  `ts.server.ProjectService` (`project-service/dist/createProjectService.js:48`, `:101`). It replaces
  `sys.require` with a stub by default, so TypeScript language-service plugins are not loaded
  (`:61-70`), unless `loadTypeScriptPlugins` is set. This is the `ts.server` path that the TypeScript
  review keeps out of scope, so type-aware linting needs a new review.
- **Load-time code.** `typescript-eslint/dist/index.js:41-53` reads `ts.versionMajorMinor` and refuses
  TypeScript 7. Nothing else runs at load.

### 4.7 The `cacheable` stack loads on every run

- **The import chain.** `lib/eslint/eslint-helpers.js:23` requires `lib/cli-engine/lint-result-cache.js`,
  and that file requires `file-entry-cache` at its top (`:13`). The constructor is used only with
  `--cache` (`eslint-helpers.js:1074-1075`), but the import is unconditional.
- **What it pulls in.** `file-entry-cache` → `flat-cache` → `cacheable` → `@cacheable/memory`,
  `@cacheable/utils`, `@keyv/bigmap`, `keyv`, `@keyv/serialize`, `hookified`, `qified` (with its own
  `hookified` 2.2.0) and `hashery`; plus `flatted` (`webreflection`). That is all 12 `jaredwray` entries;
  11 have him as sole maintainer (`keyv` adds `lukechilds`). The edges are from the lockfile, and the
  requires sit at the top of each `dist/index.cjs`, so their module scope executes on every `eslint` run
  (inferred from the code, not run).
- **The audit.** The `dist/` files were grepped as part of section 4.2. They require only each other,
  `node:fs`, `node:path`, `node:crypto` and `node:buffer`. No network, no processes, no environment reads.
- **The risk is the future, not these versions.** Section 5 has the compromise history.

### 4.8 Environment variables read

| Variable | Package | Effect |
|---|---|---|
| `ESLINT_FLAGS` | `eslint` | adds feature flags |
| `TIMING` | `eslint` | rule timing output |
| `DEBUG`, `DEBUG_*` | `debug` | diagnostic logging to stderr (paths, config); also `--debug` |
| `TYPESCRIPT_ESLINT_PROJECT_SERVICE` | typescript-estree | **turns on the project service when `project` is set** |
| `TYPESCRIPT_ESLINT_EXPERIMENTAL_BACKEND` | typescript-estree | `tsgo` backend |
| `TYPESCRIPT_ESLINT_IGNORE_PROJECT_AND_PROJECT_SERVICE_ERROR` | typescript-estree | silences an error |
| `TSESTREE_SINGLE_RUN`, `CI` | typescript-estree | single-run mode |
| `TSESTREE_NO_INVALIDATION` | typescript-estree | watch-program cache |
| `NODE_ENV` | typescript-estree | deprecation warnings |
| `comspec`, `PATH` | `cross-spawn` | only on the spawn flags of section 4.2 |
| `__MINIMATCH_TESTING_PLATFORM__` | `minimatch` (both sets) | test hook for the platform |

No package reads credentials, home directories or cloud metadata.

### 4.9 Obfuscation

- **Minified code.** The only minified file is `ajv/dist/ajv.min.js`, which ESLint does not load: it uses
  `lib/`.
- **Long lines.** The long lines are Unicode tables (`acorn`, `@eslint-community/regexpp`) and source maps
  (`hookified`, `hashery`, `regexpp`).
- **Encoded payloads.** There are no base64 blobs and no hex-encoded strings beyond those tables.

## 5. Advisories and supply-chain incidents

**Pinned versions.** `npm audit --package-lock-only` reports 0 vulnerabilities for 96 dependencies. It sends
only the lockfile's names and versions to the registry. OSV `querybatch` for the 96 exact versions returns
no entries. The GitHub advisory database has none for `typescript-eslint` or any `@typescript-eslint/*`
package. For `eslint` it has only the 2021 ReDoS `GHSA-jcgq-xh2f-2hfm` and the withdrawn
`GHSA-p5wg-g6qr-c7cg`, neither of which affects 10.15.0.

**Malware history of names in this tree** (OSV, any version):

| Incident | Affected names in this tree | Bad versions | Pinned here |
|---|---|---|---|
| **2026-08-04: `jaredwray` npm and GitHub account compromise** (`keyv`/`cacheable` families). Trojanized releases were cut through the projects' own GitHub Actions, **with valid provenance** | `cacheable` (MAL-2026-11963), `@cacheable/memory` (MAL-2026-11558), `@cacheable/utils` (MAL-2026-11561), `file-entry-cache` (MAL-2026-11970), `flat-cache` (MAL-2026-11971), `keyv` (MAL-2026-11524), `@keyv/bigmap` (MAL-2026-12007; one scanner found no malicious behaviour) | 2.5.1, 2.2.1, 2.5.1, **11.1.6**, 6.1.24, 6.0.0, 6.0.0 | 2.5.0, 2.2.0, 2.5.0, 11.1.5, 6.1.23 (all published 2026-06-27), 5.6.0, 1.3.1: **all before the compromise**. The bad versions have been removed from the registry. `eslint` 10.15.0 pins `file-entry-cache` to `11.1.5 \|\| >11.1.6 <12`, which excludes the bad release. `jaredwray` has published again since (`hookified` 3.2.0 on 2026-11-22, `hashery` 3.0.6 on 2026-11-13) and is still the sole maintainer of 11 of the 12 entries |
| **2025-09-08: `qix` account phishing** (chalk/debug) | `debug` (MAL-2025-46974, GHSA-8mgj-vmr8-frr6) | 4.4.2 | 4.4.3 (2025-09-13), the clean re-release |
| **2025-07-18: `eslint-config-prettier` and friends** (CVE-2025-54313, GHSA-f29h-pxvx-f335) | none. `eslint-config-prettier`, `eslint-plugin-prettier`, `synckit`, `@pkgr/core` and `napi-postinstall` are not in the tree | 8.10.1, 9.1.1, 10.1.6, 10.1.7 and others | not affected |

The other OSV entries against these names are old ReDoS and prototype-pollution advisories on earlier
majors (`minimatch`, `brace-expansion`, `ajv` 6.x below 6.12.3, `semver`, `debug`, `ms`, `glob-parent`,
`word-wrap`, `cross-spawn` below 7.0.5, `@eslint/plugin-kit` below 0.3.4, `flatted`, `picomatch`, `uri-js`).
None matches a pinned version.

**Lesson for the conditions.** In the most recent incident, provenance and trusted publishing did not help:
the attacker used them. What would have protected this repo is an exact lockfile, a minimum release age,
and a review on every change. Conditions 1, 2 and 9 are those three.

## 6. Use in CI and in the worker VM

```yaml
# Reviewed in docs/security/eslint-review.md. Any change to the lockfile is a new review.
- run: npm ci --ignore-scripts --no-audit --no-fund
- run: node tools/verify/lockfile.ts      # exactly the reviewed entries, names, versions, integrity, resolved URLs
- run: node tools/verify/lint-guard.ts    # one eslint.config.* in git, no node_modules/ or symlinks in git
- run: >-
    ./node_modules/.bin/eslint
    --config tools/verify/eslint.config.mjs
    --no-inline-config
    --max-warnings 0
    src tools
  env:
    NODE_DISABLE_COMPILE_CACHE: "1"
```

- **The two checks.** `tools/verify/lockfile.ts` (the TypeScript review's check, extended) and
  `tools/verify/lint-guard.ts` are our own scripts, not yet written.
- **The node flag.** The repo runs its own scripts with `node --disallow-code-generation-from-strings`.
  ESLint cannot run under that flag, because ajv compiles rule schemas with `new Function`
  (`ajv/lib/compile/index.js:125`, called from `eslint/lib/config/config.js:435`). This is inferred from
  the code, not tested. The lint step therefore runs `bin/eslint.js` without it, which is one more reason
  to keep the step in the sandboxed account.
- **CI job.** `permissions: contents: read`, `actions/checkout` with `persist-credentials: false`, no
  secrets, and a job timeout.

**Worker VM (no internet, arm64).**

1. Carry in the reviewed tarballs: 96, or 97 for the cooled set.
2. Check every sha512 against the lockfile.
3. Add them to npm's cache with `npm cache add <file>`.
4. Run `npm ci --offline --ignore-scripts`.
5. Run the same `eslint` command as `checker`, through `repo-tool`.

The tree has no platform packages, so the same lockfile serves x64 and arm64. This sequence was not tested.

## 7. Conditions

1. **Exact pins.**
   - `devDependencies` holds exactly `"eslint": "10.15.0"`, `"typescript-eslint": "8.72.2"` (or `"8.74.0"`;
     see condition 2) and `"typescript": "6.0.3"`: no ranges, no `dependencies`, nothing else.
   - `package-lock.json` is committed.
   - `tools/verify/lockfile.ts` fails unless the lockfile's `packages` keys are exactly the reviewed
     set, each with the reviewed `version`, `integrity` and a `resolved` URL under
     `https://registry.npmjs.org/`.
   - It also fails on any `hasInstallScript`, and on any `jiti`, `@typescript/native*`, `eslint-plugin-*`,
     `eslint-config-*` or `eslint-formatter-*` entry.
   - It runs before anything else.
2. **Minimum age.** Every lockfile entry is at least 14 days old when the lockfile is committed. Today
   (2026-11-27) that means the cooled set. The latest set is eligible from 2026-12-11T10:55Z. Resolve
   with `npm install --package-lock-only --ignore-scripts --before=<now minus 14 days>`, and review
   what that produces.
3. **Install.** `npm ci --ignore-scripts --no-audit --no-fund`. In the VM, add `--offline` and use the
   carried tarballs. Never `npm install`, `npm update` or `npx`.
4. **Command.**
   - Call it by path, `./node_modules/.bin/eslint`, never `npx eslint`.
   - Use exactly `--config tools/verify/eslint.config.mjs --no-inline-config --max-warnings 0 <paths>`.
     `--print-config` may be used for debugging.
   - Never `--init`, `--mcp`, `--inspect-config`, `--env-info`, `--fix`, `--fix-dry-run`, `--cache*`,
     `--output-file`, `--suppress-*`, `--prune-suppressions`, `--plugin`, `--parser`, `--rule`, `--flag`,
     `--format` or `--concurrency`.
   - No editor integration, ESLint language server or `@eslint/mcp`, in the VM or in CI.
5. **The config.**
   - There is one file, `tools/verify/eslint.config.mjs`. It sits under a protected path, so a change
     needs the owner (ADR 0005).
   - It imports only `eslint/config` (`defineConfig`) and `typescript-eslint`.
   - It uses only the non-type-aware presets (`tseslint.configs.recommended`, `strict`, `stylistic`).
     No `*TypeChecked` presets, and no `parserOptions.project`, `projectService`, `programs` or
     `EXPERIMENTAL_backend`.
   - It sets `linterOptions: { noInlineConfig: true, reportUnusedDisableDirectives: "error" }`.
   - It has no `processor`, no other plugins and no `languageOptions.parser` other than
     typescript-eslint's.
   - ESLint's own `recommended` set needs `@eslint/js`, which is a new package and a new review.
6. **The tree.** `tools/verify/lint-guard.ts` fails unless:
   - `git ls-files` contains exactly one `eslint.config.*`, the one above;
   - no path under `node_modules/`;
   - no symlink (mode `120000`).
7. **Environment.**
   - Set `NODE_DISABLE_COMPILE_CACHE=1`.
   - Never set `ESLINT_FLAGS`, `TYPESCRIPT_ESLINT_PROJECT_SERVICE`,
     `TYPESCRIPT_ESLINT_EXPERIMENTAL_BACKEND` or `NODE_ENV=development`.
   - `DEBUG` stays unset in CI logs.
   - No secrets in the job or the VM, as today.
8. **Where.**
   - CI on GitHub-hosted Linux, with `contents: read` and no secrets.
   - The worker VM, as `checker`.
   - Never on a developer Mac, never at application runtime, and never in another repository on the
     strength of this review.
9. **Re-review** on any lockfile change, patch releases included, and on the triggers below.
10. **TypeScript review.** That review's approved calls (its condition 6.5) gain one indirect caller:
    `typescript-eslint` calling `ts.createSourceFile`. The owner should note that in
    `docs/security/typescript-review.md` or in the decisions log.

## Maintenance cost

- **Release pace.** `eslint` releases every two weeks, `typescript-eslint` every Monday. In the last 90
  days, 22 of the 96 entries had a new release.
- **Size of a bump.** One step of typescript-eslint changes 11 entries. The 8.72.2 to 8.74.0 step changed
  17, transitive ones included.
- **What each bump costs.** Per changed entry:
  - download the tarball, and check its integrity and signature;
  - check the scripts;
  - run the capability grep of section 4.2 and diff it against the previous version;
  - look up OSV;
  - for the two direct packages, check the tag or provenance.

  Scripted, that is about an hour per bump.
- **Suggested cadence.** Do not chase every release. Re-pin quarterly, or when an advisory affects a pinned
  version, and keep the 14-day minimum age every time.
- **Coupling.** typescript-eslint refuses TypeScript 7 (section 4.6), so a later move to TS 7 waits on it.

## Residual risk

1. **Breadth of trust.** 110 maintainer accounts can publish to some entry in the tree. The exact pins
   stop a new release from reaching the repo silently, but every re-pin is exposed to whatever is the
   latest at that moment. Condition 2 narrows that window.
2. **The `cacheable` stack.** It is loaded on every run, it is single-maintainer, and it was compromised
   in 2026. The pinned versions are clean, but any re-pin needs that family checked first.
3. **`eslint` has no provenance.** Its trust rests on the `eslintbot` token and the Jenkins release
   pipeline. The blob equality with the tag shows that the package is what is in the repository; it does
   not show who pushed to the repository.
4. **The config is code.** Under conditions 5 and 6 it is one owner-reviewed file. A change to it is
   still code execution in CI and in the VM, within their existing sandboxes.
5. **The code is large.** About 16 MB of JavaScript (not counting `typescript`) runs with the job's
   permissions. In both places that means no secrets and, in the VM, no network and a read-only checkout.

## Re-review if

- any version, integrity or lockfile entry changes;
- type-aware linting, a plugin, `@eslint/js`, a formatter, a TypeScript config or `--fix` is wanted;
- the job gains a secret, a write token or network access in the VM;
- an entry gains a lifecycle script, a native file or a new publisher, or a `jaredwray`-maintained entry
  changes version;
- an advisory or malware report is published against any name in the tree;
- ESLint is to run anywhere other than CI and the VM.

## Adjacent findings (outside this file, not changed)

- The repo has no `.github/workflows/` yet, so the CI conditions are untested against a real job.
- ADR 0002 ("zero third-party dependencies", one devDependency) would need an amendment. With this
  change there are three direct devDependencies and 96 or 97 installed packages.

## Could not verify

- **Nothing was run.** That a plain `eslint` run writes only the compile cache, that ajv fails under
  `--disallow-code-generation-from-strings`, that `--config` fully stops the per-directory search, and
  that the offline VM install works are all inferred from the code.
- **Coverage.** All 96 tarballs were grepped for capabilities, not read in full.
  `@typescript-eslint/*/dist` was not rebuilt from source.
- **Signatures.** Only 12 registry signatures (`eslint` and the 11 typescript-eslint packages) were
  verified with `openssl`. Provenance was checked by subject digest and claims, not by Sigstore
  certificate chain or Rekor inclusion.
- **The cooled set.** Its 17 differing entries were hash-checked and grepped. Their signatures and
  provenance subjects were not checked.
- **Symlinks.** How ESLint's file walk treats symlinks was not traced; condition 6 forbids them instead.
- **The incident details** (that the attacker used the projects' own workflows) come from the OSV entries'
  text and the vendor write-ups they cite, which were not read.

## Sources

- **npm registry**
  - `npm view eslint dist-tags`; `npm view eslint@10.15.0`; `npm view typescript-eslint@8.74.0`.
  - The version documents (`registry.npmjs.org/<name>/<version>`) and packuments of all 96 entries.
  - `registry.npmjs.org/-/npm/v1/keys`; `…/-/npm/v1/attestations/<name>@<version>` for the 31 attested
    entries.
- **Lockfiles and tarballs.** Scratch lockfiles `review-eslint/package-lock.json` (latest) and
  `review-eslint-cooled/package-lock.json` (cooled); the 96 plus 17 tarballs from their `resolved` URLs.
- **GitHub**
  - `repos/eslint/eslint`: the repo; `git/ref/tags/v10.15.0`; tag object `e0754075`; commit `a2101d99`;
    `git/trees/a2101d99?recursive=1`; `releases/tags/v10.15.0`.
  - `repos/typescript-eslint/typescript-eslint`: the repo; tag `v8.74.0`; commits `5987e7c9` and
    `dccfeb95`; `actions/runs/45223374112`; `contents/.github/workflows/release.yml`.
  - `repos/eslint/rewrite`, `eslint/js`, `jaredwray/cacheable`, `eslint-community/regexpp`.
  - `advisories?ecosystem=npm&affects=<name>`.
- **Advisories.** `npm audit --package-lock-only --json`; `https://api.osv.dev/v1/querybatch`, `/v1/query`
  and `/v1/vulns/<id>` (MAL-2026-11558, -11561, -11524, -11963, -11970, -11971, -12007, MAL-2025-46974,
  GHSA-f29h-pxvx-f335).
- **This repo** (read only): `package.json`, `docs/worker.md`, `docs/security/typescript-review.md`.
