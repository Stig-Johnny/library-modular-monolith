---
title: "Security review: JUnit 6.1.3 (console standalone jar) and xerial sqlite-jdbc 3.54.1.0 for the Java port"
description: "Review under the third-party code rule of two Maven Central artifacts for the P10 Java port of library-modular-monolith: the single signed junit-platform-console-standalone 6.1.3 jar as the test framework (JUnit's own assertions, no AssertJ), and xerial sqlite-jdbc 3.54.1.0 (bundling SQLite 3.54.1 as JNI native code) for persistence. Both run offline from hash-checked local jars in the isolated Linux arm64 worker VM as `checker`, and in GitHub Actions ubuntu-24.04 x64 with no secrets, under the accepted Temurin 25.0.5.1+2 / no-build-tool conditions. Both artifacts verify: Central checksums, PGP signatures from cross-checked project keys, and for JUnit a SLSA provenance attestation tied to the r6.1.3 tag. JUnit gets APPROVE-WITH-CONDITIONS: no native code, every auto-registered reporting listener off by default, and a fixed launch command. sqlite-jdbc gets APPROVE-WITH-CONDITIONS with more weight: about 1.1 MB of native C per platform that runs inside the JVM, a patched SQLite with extra C functions registered on every connection (seven unmerged memory-safety PRs against them), extraction to a temp dir and a `uname` subprocess by default, and no build provenance for the jar. The conditions remove the extraction and the subprocess, scope native access to one module, and keep the SQL surface fixed. The owner decides."
type:     decision
date:     2026-11-28
status:   accepted (owner, 2026-11-28: "Approve all four (Recommended)"); both artifacts under the conditions in section 7 (D27)
recommended: [
  "org.junit.platform:junit-platform-console-standalone 6.1.3: 2,997,949 bytes, SHA-256 e62b96ac475dbcde8599ea905d088f65d90778f86e259b856a49fa5c4ea256ec, Jupiter engine only, fixed command (§7.1)",
  "org.xerial:sqlite-jdbc 3.54.1.0: 12,132,578 bytes, SHA-256 f8dce420a6016278497f4f0560f65602b9db858de141b541cf91a4644ebe4639, loaded from a pre-extracted, hash-checked libsqlitejdbc.so (aarch64 2deb5084...83ee, x86_64 9149f234...b44c), native access for module sqlite.jdbc only (§7.2)"
]
rejected: [
  "junit-platform-console-standalone 6.2.0-M1 (a milestone; not reviewed)",
  "The Vintage (JUnit 4) and Suite engines inside the standalone jar: excluded by --include-engine junit-jupiter",
  "OpenTestReportGeneratingListener, UniqueIdTrackingListener, the legacy XML reports (--reports-dir), and JFR listeners: kept off",
  "sqlite-jdbc's default loading path (extract to java.io.tmpdir, run `uname -o`), `--enable-native-access=ALL-UNNAMED`, `jdbc:sqlite::resource:` URLs, enable_load_extension, and backup/restore statements",
  "Building libsqlitejdbc ourselves or using the OS libsqlite3: not possible without a separate review (§4.5)"
]
reviewer: "AI subagent (Claude Opus 5.5, claude-opus-5-5), fresh context, for the lead"
written-at: "2026-11-28T13:03:45Z"
---

# Security review: JUnit 6.1.3 and sqlite-jdbc 3.54.1.0 for the Java port

## Scope

The owner accepted the Java toolchain review (`docs/security/java-toolchain-review.md` on
`docs/issue-33-three-languages`, status "accepted (owner, 2026-11-28: "Approve both
(Recommended)")"). That review approves Temurin 25.0.5.1+2 with no build tool, calls JUnit 6.1.x
"an optional later upgrade, with its own review" (verdict 2e), and leaves persistence open (§2.7).
The owner has since chosen:

1. **JUnit Jupiter 6.1.3**, run through the single `junit-platform-console-standalone` jar, with
   JUnit's own assertions and no AssertJ;
2. **SQLite through xerial `sqlite-jdbc`**.

Both run in two places, and never on a developer machine:

- **The worker VM**: Ubuntu, Linux **arm64**, no internet, repository code as the unprivileged
  `checker` account in a fresh systemd unit per check (`docs/worker.md`, "Boundary").
- **CI**: GitHub-hosted `ubuntu-24.04` **x64**, read-only token, no secrets.

Compile and tests run **offline from hash-checked local jars**, through the fixed commands in a
protected path that the toolchain review requires (its §2.5). Every condition there still applies.
This review adds to them and relaxes none.

Out of scope and **not approved**: AssertJ, Mockito, any other JUnit artifact, Gradle or Maven,
and any SQLite driver other than this jar.

## Method

On 2026-11-28, from 12:46 UTC:

- **Maven Central** (`repo1.maven.org`): `maven-metadata.xml` for both artifacts. Then, with curl,
  into a new empty directory (`review-maven/`): the `.jar`, `.jar.asc`, `.jar.md5`, `.jar.sha1`,
  `.jar.sha256`, `.jar.sha512`, `.pom`, `.pom.asc` and `.pom.sha1/256/512` of both, and JUnit's
  Gradle `.module` file. sqlite-jdbc publishes no `.module`.
- **Checksums**: SHA-1, SHA-256 and SHA-512 recomputed with `shasum`, MD5 with `md5`, and each
  compared with Central's file.
- **PGP**: issuer fingerprints read with `gpg --list-packets`. Each key was fetched from
  `keyserver.ubuntu.com` and from `keys.openpgp.org`, and cross-checked against an independent
  record (§2.2). Signatures were checked with `gpg --verify --status-fd 1` in a **fresh
  `GNUPGHOME`**. **Negative controls**: JUnit's jar signature against the sqlite-jdbc jar, and
  sqlite-jdbc's jar signature against its POM, both returned `BADSIG`. `gpgconf --kill all`
  afterwards, and `pgrep` found no agent left for that home.
- **Build provenance**: `gh attestation verify` (the GitHub CLI, already in use) for both jars,
  with a wrong-ref negative control for JUnit. For sqlite-jdbc, the GitHub Actions artifacts of the
  native-build run were downloaded through the API into another empty directory and compared with
  the libraries in the jar.
- **Contents**: `unzip -l` and `unzip -Z1`, and `unzip -p` to stdout for the manifest, the
  `META-INF/services/*` files, `META-INF/shadowed-artifacts` and the properties files. The two Linux
  native libraries (aarch64, x86_64) were written out with `unzip -p` as data and read with
  `shasum`, `file`, `strings` and `objdump -p`. Every class file was scanned with `strings` for
  references to processes, sockets and URLs, native loading and `sun.misc.Unsafe`.
- **Source** at the release commits, through the GitHub API: `junit-team/junit-framework` at
  `f59f60d2` (tag `r6.1.3`); `xerial/sqlite-jdbc` at `2b39e1f8` (tag `3.54.1.0`): the loader, the
  connection, the configuration, OSInfo, the Makefiles and the workflows.
- **Advisories**: the GitHub Advisory Database (per package, ecosystem maven), each repository's
  security advisories, OSV `querybatch` for all 16 components (with sqlite-jdbc 3.41.0.0 as the
  **negative control**, which returned GHSA-6phf-6h5g-97j2), NVD keyword search, and
  `sqlite.org/cves.html`.

**Nothing downloaded was executed**: no `java`, no `javac`, no `jar`, no JUnit, no SQLite, no
native library loaded, and no `make`. Python ran only with `-I`, on files passed as arguments.

## Verdicts (recommendations; the owner decides)

| # | Component | Pin | Verdict |
|---|---|---|---|
| 1 | **`junit-platform-console-standalone` 6.1.3**: the test framework, the Jupiter engine only | SHA-256 `e62b96ac475dbcde8599ea905d088f65d90778f86e259b856a49fa5c4ea256ec`, SHA-512 `ba9f93c8e45cba7231e4af859152cc6410684d56814768efee868eca8e27c7f01a28ffd1add0e13e4f675dcf0a9f01b235a949040f390c75d8269bf07eab8a79` | **APPROVE-WITH-CONDITIONS (§7.1, §7.3)** |
| 2 | **`sqlite-jdbc` 3.54.1.0**: the JDBC driver, SQLite 3.54.1 | SHA-256 `f8dce420a6016278497f4f0560f65602b9db858de141b541cf91a4644ebe4639`, SHA-512 `72a77c548dc4ffa2e39abfc5d2740a86bebc710aa91c129a3d8b8a1f6747e5c8fb53e3499f5286cbb48c981a25f3d492acc2c9c976092cae1aecf04c9236dbc7` | **APPROVE-WITH-CONDITIONS (§7.2, §7.3)**. It carries more residual risk than JUnit (§Residual risk) |
| 2a | Its `Linux/aarch64/libsqlitejdbc.so` (VM) | SHA-256 `2deb508458a39049204b0e92db5d82e53598eb4e2d34dff3ee29cc47a38f83ee` | Part of 2, pre-extracted and hash-checked |
| 2b | Its `Linux/x86_64/libsqlitejdbc.so` (CI) | SHA-256 `9149f234a03da04caba72ce534dfa0f0e5b999ae8d03d630034be65f24c7b44c` | Part of 2, pre-extracted and hash-checked |
| — | JUnit 6.2.0-M1, the Vintage and Suite engines, the reporting listeners | n/a | **NOT APPROVED** (milestone; off by condition) |

**Read this first.**

- **The standalone jar is 16 artifacts, not one.** `META-INF/shadowed-artifacts` lists
  `junit:junit:4.13.2`, `org.hamcrest:hamcrest-core:1.3`, `org.apiguardian:apiguardian-api:1.1.2`,
  `org.opentest4j:opentest4j:1.3.0`, `org.opentest4j.reporting:open-test-reporting-tooling-spi:0.2.5`
  and 11 JUnit 6.1.3 modules, among them the **Vintage engine** and the **Suite engine**. Picocli
  4.7.7, FastCSV 4.2.0 and open-test-reporting events 0.2.5 are relocated under `.../shadow/`.
  **jspecify is not bundled** (an optional OSGi import only). It contains **no native code**.
- **sqlite-jdbc is mostly native code.** The jar holds 23 native libraries for 7 operating-system
  families. Each Linux one is a JNI glue layer (`NativeDB.c`) plus the SQLite 3.54.1 amalgamation,
  **patched at build time** to register 19 extra C functions (`extension-functions.c`) on every
  connection. By default the driver writes the library into `java.io.tmpdir` and runs `uname -o`
  as a subprocess to detect Android. The conditions turn both off.

## 1. Trust signals

| Signal | JUnit | sqlite-jdbc |
|---|---|---|
| Repository | `junit-team/junit-framework`: created 2015-01-11, EPL-2.0, 7,064 stars, last push 2026-11-27 | `xerial/sqlite-jdbc`: created 2014-08-06, Apache-2.0 (SQLite itself public domain), 3,309 stars, last push 2026-11-24 |
| Release | `r6.1.3` published 2026-08-07T13:11:01Z, GitHub release **immutable: true**. Tag object `4bbfe659` → commit `f59f60d2cebdf2224235d81f781b1f310cbc8138`, tag signature verified by GitHub | `3.54.1.0` published 2026-10-29T05:52:49Z by `github-actions[bot]`, **immutable: false**. Tag → `2b39e1f8b315fbe11cdd7271ee929ae8f9638e07` ("chore(release): 3.54.1.0 [skip ci]"), unsigned |
| Latest stable | **6.1.3**. Central `<latest>` is `6.2.0-M1` (a milestone, 2026-11-15) | **3.54.1.0** (Central `<release>`, 2026-10-29). SQLite 3.54.1 (2026-10-16) is also the latest SQLite (`sqlite.org` index) |
| Build | `Built-By: JUnit Team`, `Created-By: 25.0.4 (Eclipse Adoptium 25.0.4+7-LTS)`, `Build-Revision: f59f60d2...` equals the tag commit | Java built and published by `ci.yml` job "Deploy" (`workflow_dispatch` by maintainer `gotson`, run 40823754814, 2026-10-29T05:30Z). Native libraries built by `build-native.yml` and **committed to the repository** by a bot (§4.1) |
| Security process | One repository advisory (GHSA-m43g-m425-p68x, §5) | One repository advisory (GHSA-6phf-6h5g-97j2, §5). Seven open PRs claim native memory-safety fixes (§4.4) |

## 2. Version and release artifacts

### 2.1 Central facts and checksums

| | `junit-platform-console-standalone-6.1.3` | `sqlite-jdbc-3.54.1.0` |
|---|---|---|
| Jar size | 2,997,949 bytes, 2,135 entries, 6,921,734 bytes unpacked | 12,132,578 bytes, 206 entries, 21,935,685 bytes unpacked |
| Last-Modified on Central | 2026-08-07 12:27:00 GMT | 2026-10-29 05:59:07 GMT |
| Jar SHA-1 | `bb65bef57072d36433e8a863016163858c926113` | `b74a59de3ae1dbab7c550fe7c46099980261a676` |
| Jar SHA-256 | `e62b96ac475dbcde8599ea905d088f65d90778f86e259b856a49fa5c4ea256ec` | `f8dce420a6016278497f4f0560f65602b9db858de141b541cf91a4644ebe4639` |
| Jar SHA-512 | `ba9f93c8e45cba7231e4af859152cc6410684d56814768efee868eca8e27c7f01a28ffd1add0e13e4f675dcf0a9f01b235a949040f390c75d8269bf07eab8a79` | `72a77c548dc4ffa2e39abfc5d2740a86bebc710aa91c129a3d8b8a1f6747e5c8fb53e3499f5286cbb48c981a25f3d492acc2c9c976092cae1aecf04c9236dbc7` |
| POM SHA-256 | `a8a5f228ffd13cadc03b5d08c7e51df9bd508dbbf06f783b327f3819246019b4` | `7c6966b225aedf0110b11a68ccbe5d053a45074e4f45aa2e93a48901e31d677e` |
| POM SHA-512 | `6dc8476d1c18d9145b7549a1d7bec2267ac18a57eddd11754332c4be5b7d04ba44d93e0482bd8cf24f988b9b2c722a3031898177f7574ddd20f0bf01d6599646` | `90be8241a87f56c4dd4231e958710a4b4a81961bb81820d49cef5807f373edc0094ca12b256208cc9d5885d332fb4139e48dfea6221f7c4deab9328ed5cfb4dd` |
| Checksum result | SHA-1, SHA-256, SHA-512 and MD5 **match** Central's files | same, **all match** |
| POM dependencies | **none** (the `.module` file's variants also have none) | `org.slf4j:slf4j-api` 1.7.36 `optional`, `org.graalvm.sdk:nativeimage` `provided`; the rest are `test` scope (JUnit, AssertJ, junit-pioneer, Mockito, ArchUnit, logback). **Nothing is needed at run time** |

Central's checksum files sit next to the artifact on the same server, so they detect corruption,
not a malicious upload. The signatures (§2.2) and the provenance (§2.3) carry the authenticity.

### 2.2 PGP signatures

| | JUnit | sqlite-jdbc |
|---|---|---|
| Issuer fingerprint | `FF6E2C001948C5F2F38B0CC385911F425EC61B51` (RSA 4096, created 2018-04-08) | `C1CBA75EC9BD0BAF8061935459E05CE618187ED4` (Ed25519, created 2022-07-29) |
| Key user IDs | Marc Philipp (`marc@junit.org`, `mail@marcphilipp.de`, …), JUnit's lead maintainer | "Taro L. Saito (For GitHub Actions) <leo@xerial.org>": a key **held in CI secrets** (`ci.yml` passes `MAVEN_GPG_KEY: ${{ secrets.GPG_KEY }}` to `mvn deploy -Dgpg.signer=bc`) |
| How obtained | `keyserver.ubuntu.com` and `keys.openpgp.org` (same primary key) | `keyserver.ubuntu.com`. `keys.openpgp.org` returned the key without user IDs (unverified e-mail) |
| Cross-check | The project's own `KEYS` file in `junit-team/junit-framework` (added 2019-09-28, commit `729ffce00c` "Document release signing keys") lists `FF6E2C001948C5F2F38B0CC385911F425EC61B51`. `androidx/androidx`'s `gradle/verification-metadata.xml` trusts it for `org.junit`, `junit` and `org.apiguardian` | The project publishes no `KEYS` file or fingerprint. **Independent cross-check only**: `androidx/androidx`'s `gradle/verification-metadata.xml` trusts `C1CBA75E...7ED4` for group `org.xerial` |
| Jar | `GOODSIG`, `VALIDSIG FF6E2C00...1B51`, made 2026-08-07 | `GOODSIG`, `VALIDSIG C1CBA75E...7ED4`, made 2026-10-29 |
| POM | `VALIDSIG`, same key | `VALIDSIG`, same key |
| Negative control | Its jar `.asc` on the sqlite-jdbc jar: `BADSIG` | Its jar `.asc` on its POM: `BADSIG` |

The sqlite-jdbc signature proves that **whoever controls the repository's CI secrets** published
it, not that a person reviewed it. A compromised maintainer account or workflow could sign a
malicious jar with the same key. The hash pin, not the key, is the approval.

### 2.3 Build provenance

- **JUnit: verified SLSA provenance.** `gh attestation verify` on the jar with `--repo
  junit-team/junit-framework --source-ref refs/tags/r6.1.3 --signer-workflow
  junit-team/junit-framework/.github/workflows/release.yml` succeeded (exit 0). The certificate
  binds the jar's SHA-256 to `release.yml@refs/tags/r6.1.3`, commit `f59f60d2...`, run
  `31178550367` attempt 1, `github-hosted`, predicate `https://slsa.dev/provenance/v1`. **Negative
  control**: the same jar with `--source-ref refs/tags/r6.1.2` failed ("expected
  SourceRepositoryRef to be refs/tags/r6.1.2, got refs/tags/r6.1.3").
- **sqlite-jdbc: no attestation** (`attestations/sha256:f8dce420...` returns 404). What could be
  traced instead:
  - The two Linux libraries in the jar are **byte-identical to the git blobs at the tag**:
    aarch64 blob `8c3eea5aa82d...`, x86_64 blob `3560a98395a2...`, by `git hash-object`.
  - Those blobs were committed by `github-actions` in `033f6c348a` ("chore: update native
    libraries", 2026-10-29T04:58:06Z), whose parent is `1dee4e5a1c` ("feat(sqlite): upgrade to
    sqlite 3.54.1").
  - `build-native.yml` run **40820302094** (workflow_dispatch, 2026-10-29T04:53:59Z, head
    `1dee4e5a1c`, success) still holds its artifacts. `native-libs-linux-arm64` (zip
    `sha256:f9150f79...f781`) and `native-libs-linux64` (zip `sha256:cf91d094...af63`) were
    downloaded. Their API digests match the zips, and **the `.so` inside each equals the jar's
    library** (2deb5084... and 9149f234...).
  - So the native code in the jar is what a GitHub-hosted run built from the tagged tree. The
    Java classes were **not** traced to a build: the Deploy run's output has no attestation, and
    the jar was not rebuilt.

## 3. JUnit: static audit of the standalone jar

### 3.1 What is inside

| Content | Entries | Notes |
|---|---|---|
| `org/junit/platform/**` (commons, engine, launcher, console, reporting, suite) | 922 | Console `Main-Class: org.junit.platform.console.ConsoleLauncher` |
| `org/junit/jupiter/**` (api, engine, params) | 654 | FastCSV 4.2.0 relocated to `org/junit/jupiter/params/shadow/de/siegmar/fastcsv` (70 entries) |
| JUnit 4.13.2 (`junit/**`, `org/junit/{runner,runners,rules,internal,experimental,…}`) and `org/junit/vintage/**` | ~420 | The Vintage engine runs JUnit 4 tests. **Not needed**; excluded by condition |
| Hamcrest core 1.3 (`org/hamcrest/**`) | 48 | Comes with JUnit 4 |
| Picocli 4.7.7 (`org/junit/platform/console/shadow/picocli`) | ~150 | Version from `gradle/libs.versions.toml` at the tag |
| opentest4j 1.3.0, open-test-reporting 0.2.5 (relocated under `org/junit/platform/reporting/shadow`), apiguardian 1.1.2 | ~90 | XSD schemas included as resources |
| Native code (`.so`, `.dll`, `.dylib`, `.jnilib`) | **0** | No `sun/misc/Unsafe` reference in any class |
| `module-info.class` | **0** | `Automatic-Module-Name: org.junit.platform.console.standalone`. No `Enable-Native-Access` or `Launcher-Agent-Class` attribute in the manifest |

### 3.2 Service loaders that register themselves

`META-INF/services` in the jar:

| Service | Entries | Active by default? |
|---|---|---|
| `org.junit.platform.engine.TestEngine` | `SuiteTestEngine`, `JupiterTestEngine`, `VintageTestEngine` | **All three are loaded.** Condition: `--include-engine junit-jupiter` |
| `org.junit.platform.launcher.TestExecutionListener` | `UniqueIdTrackingListener`, `OpenTestReportGeneratingListener` | **Both off by default** (below) |
| `org.opentest4j.reporting.tooling.spi.htmlreport.Contributor` | `JUnitContributor` | Only for the open-test-reporting HTML tool, which is not in the jar |
| `java.util.spi.ToolProvider` | `ConsoleLauncherToolProvider` | Only if something calls `ToolProvider.findFirst("junit")` |
| `DiscoverySelectorIdentifierParser` | 13 parsers | Pure parsing |

- **`OpenTestReportGeneratingListener` (CVE-2025-53103).** It is in 6.1.3. Source at the tag
  (`junit-platform-reporting/.../OpenTestReportGeneratingListener.java`):
  - `isEnabled` is `config.getBoolean("junit.platform.reporting.open.xml.enabled").orElse(false)`
    (line 173). Off by default. <!-- allow-line-number: location in the reviewed upstream revision -->
  - When enabled, it writes `open-test-report.xml` to the reporting output dir (line 163). If <!-- allow-line-number: location in the reviewed upstream revision -->
    `junit.platform.reporting.open.xml.socket` is set, it instead connects to a **TCP socket on the
    loopback address** (lines 153-154). <!-- allow-line-number: location in the reviewed upstream revision -->
  - It records the host name, `user.name`, OS, Java version and file encoding (lines 184-194). <!-- allow-line-number: location in the reviewed upstream revision -->
  - **The Git data that leaked credentials is now a second opt-in**:
    `junit.platform.reporting.open.xml.git.enabled`, default `false` (lines 108, 177). With it on, <!-- allow-line-number: location in the reviewed upstream revision -->
    `GitInfoCollector` runs `git` as a subprocess (`GitInfoCollector$ProcessExecutor`).
  - The advisory's affected range is 5.12.0 to 5.13.1, patched in 5.13.2. 6.1.3 is not affected,
    and OSV and GitHub return nothing for 6.1.3.
  - Kept off by setting both keys to `false` explicitly, plus the listener-deactivation pattern.
- **`UniqueIdTrackingListener`**: `junit.platform.listeners.uid.tracking.enabled`, default off. When
  on, it writes a `junit-platform-unique-ids*.txt` file.
- **JFR listeners** (`org/junit/platform/launcher/jfr/`). `LauncherFactory` always calls
  `JfrUtils.registerListeners`, which registers `FlightRecordingDiscoveryListener` and
  `FlightRecordingExecutionListener` whenever `jdk.jfr.FlightRecorder` can be loaded. They emit JFR
  events, which go nowhere unless a recording runs. Leaving `jdk.jfr` out of `--limit-modules`
  removes them.
- **ServiceLoader on the test class path.** The launcher also loads `LauncherInterceptor` (only if
  `junit.platform.launcher.interceptors.enabled`), `LauncherSessionListener`, `PostDiscoveryFilter`,
  `LauncherDiscoveryListener` and `TestExecutionListener` from the context class loader, which
  includes the test class path (`LauncherFactory.java`:154-198). Jupiter extensions load the same
  way when `junit.jupiter.extensions.autodetection.enabled` is on (default off). A worker-written
  `META-INF/services` file could therefore add a filter that **drops failing tests**. The defence
  is to give the launcher no resources from the repository at all (condition 7.1.4).

### 3.3 Configuration sources

`LauncherConfigurationParameters.build()` (lines 133-147) consults, in this order: <!-- allow-line-number: location in the reviewed upstream revision -->

1. explicit parameters (`--config KEY=VALUE`);
2. `--config-resource` files;
3. JVM system properties;
4. the first `junit-platform.properties` on the class path.

So `--config` values given by the fixed runner win over a planted properties file, but only for
the keys it sets. The other keys still come from such a file. The class path must therefore contain
no repository resources (condition 7.1.4).

### 3.4 Files, network and processes at run time

- **Reports.** Nothing is written unless asked. `--reports-dir DIR` enables the legacy XML reports
  ("will be created if it does not exist", `ExecuteTestsCommand.java`:105) and sets
  `junit.platform.reporting.output.dir`. The output-directory creator calls
  `Files.createDirectories` only when a listener or a test's `TestReporter` asks for a file.
  `@TempDir` uses `java.io.tmpdir`.
- **Network.** No class opens an outbound connection by default. The only socket is the opt-in
  loopback report socket. The `java/net/URL` references are class-path scanning, resource lookup
  and the string-to-URL converter for parameterized tests.
- **Processes.** `git` from `GitInfoCollector` (opt-in, above). Picocli's usage help can query the
  terminal width, but the console does not set `usageHelpAutoWidth`. The other `Runtime` references
  are `availableProcessors()`.
- **Argument files.** Picocli expands `@file` arguments (`BaseCommand.java`:72 keeps expansion,
  without comment characters). The fixed runner must never pass an argument that starts with `@`,
  and no argument may come from the repository.
- **Environment.** `NO_COLOR` disables ANSI colours (`AnsiColorOptionMixin.java`:32). It is
  harmless, and `env -i` removes it anyway.

## 4. sqlite-jdbc: static audit

### 4.1 Bundled native libraries

The jar contains 23 libraries under `org/sqlite/native/`:

- **FreeBSD**: aarch64, x86, x86_64.
- **Linux**: aarch64, arm, armv6, armv7, ppc64, riscv64, x86, x86_64.
- **Linux-Musl**: aarch64, x86, x86_64.
- **Mac**: aarch64, x86_64.
- **Windows**: aarch64, armv7, x86, x86_64.

The two that matter here:

| | `Linux/aarch64/libsqlitejdbc.so` (VM) | `Linux/x86_64/libsqlitejdbc.so` (CI) |
|---|---|---|
| Size | 1,125,568 bytes | 1,107,584 bytes |
| SHA-256 | `2deb508458a39049204b0e92db5d82e53598eb4e2d34dff3ee29cc47a38f83ee` | `9149f234a03da04caba72ce534dfa0f0e5b999ae8d03d630034be65f24c7b44c` |
| `file` | ELF 64-bit LSB shared object, ARM aarch64, stripped | ELF 64-bit LSB shared object, x86-64, stripped |
| SQLite source id | `2026-10-16 14:45:20 555e07ef33f69a0957d24d8e555b702464a131d6f1607f4c3c1e4551e8e6ca76` | same |
| Compiler | `GCC: (crosstool-NG 1.25.0.26_db6f703) 8.5.0` (dockcross `linux-arm64-lts`) | `GCC: (GNU) 4.1.2 20080704 (Red Hat 4.1.2-55)` (image `xerial/centos5-linux-x86_64`) |
| `NEEDED` | `libm.so.6`, `libpthread.so.0`, `libc.so.6` (GLIBC_2.17) | same (GLIBC_2.2.5, 2.3) |
| Hardening | GNU_STACK non-executable, RELRO present, no stack protector (`__stack_chk_fail` absent) | GNU_STACK non-executable, **no RELRO**, no stack protector |
| Compile options (strings) | `ENABLE_LOAD_EXTENSION`, `ENABLE_FTS3`, `ENABLE_FTS3_PARENTHESIS`, `ENABLE_FTS5`, `ENABLE_RTREE`, `ENABLE_STAT4`, `ENABLE_DBSTAT_VTAB`, `ENABLE_MATH_FUNCTIONS`, `ENABLE_PERCENTILE`, `ENABLE_COLUMN_METADATA`, `ENABLE_UPDATE_DELETE_LIMIT`, `DEFAULT_FILE_PERMISSIONS=0666`, `MAX_LENGTH=2147483647`, plus `JDBC_EXTENSIONS` | same |

- The source id equals the one on `sqlite.org/releaselog/3_54_1.html` (SHA3-256 of `sqlite3.c`
  there: `e2b869d3...ee81`). The binary is **not** pristine SQLite, though: the `Makefile`
  (lines 96-109) runs `perl` over the amalgamation to call `RegisterExtensionFunctions(db)` in every <!-- allow-line-number: location in the reviewed upstream revision -->
  open, registers the `JDBC_EXTENSIONS` compile option and appends `src/main/ext/*.c`. These 19
  extra C function names were found in both binaries' strings: `rightstr`, `leftstr`, `charindex`,
  `strfilter`, `padl`, `padr`, `padc`, `replicate`, `reverse`, `proper`, `difference`, `square`,
  `median`, `lower_quartile`, `upper_quartile`, `stdev`, `variance`, `degrees` and `radians`. The
  file may register more (the open PRs also name `mode`); the list was not taken from the C
  source. They are callable from **any SQL on any connection**.
- **How they are built.**
  - `build-native.yml` is `workflow_dispatch` only. It parses the `Makefile`'s `native-all`
    targets into a matrix, runs `make <target>` with Docker on `ubuntu-latest` and uploads each
    result. A final job commits them to the repository with `EndBug/add-and-commit@v11`.
  - The SQLite source is fetched with `curl -L --max-redirs 0 -f` from `www.sqlite.org`, with **no
    hash check** (no checksum anywhere in `Makefile` or `Makefile.common`).
  - The images are **not pinned by digest**: `dockcross/linux-arm64-lts:latest`
    (`docker/dockcross-arm64-lts`:3) and `xerial/centos5-linux-x86_64`.
  - The actions are pinned by tag, not SHA (`actions/checkout@v7`, `upload-artifact@v7`,
    `download-artifact@v8`, `EndBug/add-and-commit@v11`, and in `ci.yml` also
    `uraimo/run-on-arch-action@v3`, `andymckay/cancel-action@0.5` and `setup-java@v6`).
  - The source-id match and the run-artifact equality (§2.3) bound what the build could have done
    to the SQLite part. They do not prove the toolchain images were clean.

### 4.2 Where and how it loads the library

`SQLiteJDBCLoader.loadSQLiteNativeLibrary()` (lines 326-389 at the tag) tries, in order: <!-- allow-line-number: location in the reviewed upstream revision -->

1. **`org.sqlite.lib.path` + `org.sqlite.lib.name`** (default name
   `System.mapLibraryName("sqlitejdbc")` = `libsqlitejdbc.so`): `System.load` of that file. **If
   this succeeds, nothing is extracted and no OS probe runs.**
2. **The jar resource for this OS.** `OSInfo.getNativeLibFolderPathForCurrentOS()` calls
   `translateOSNameToFolderName`, then `isAndroid()`, then `isAndroidTermux()`, which runs
   **`uname -o` through `Runtime.exec`** (resolved via `PATH`, `OSInfo.java`:139-145). `isMusl()`
   reads `/proc/self/map_files`. The library is then copied to `org.sqlite.tmpdir` (default
   `java.io.tmpdir`) as `sqlite-3.54.1-<UUID>-libsqlitejdbc.so` with a `.lck` file. Since
   3.54.1.0 (commit `a315b4b10f`, "create extracted library and db copy readable by owner only")
   the file is created `rw-------` before any byte is written, and it is compared with the
   resource and marked `deleteOnExit`.
3. **Every entry of `java.library.path`.**
4. **`System.loadLibrary("sqlitejdbc")`**.

Before any of these, `initialize()` calls `cleanup()`, which lists the temp dir and deletes
`sqlite-3.54.1*` files that have no `.lck`. On a shared `/tmp` that is another user's file,
deleted if permissions allow. A per-check private temp dir makes it moot.

- **A pre-extracted, hash-checked library works**: step 1 is exactly that, and it skips the
  extraction and the `uname` subprocess. Because a failed step 1 falls through to steps 2 to 4,
  the conditions make those fail closed (7.2.3).
- **The OS `libsqlite3` cannot be used.** The JNI entry points live in `NativeDB.c`, compiled into
  `libsqlitejdbc`. Ubuntu ships no such library. Building one ourselves is the `Makefile`'s
  `native` target with its unpinned source download, which would be its own review (§4.5).

### 4.3 JNI and the JDK 25 native-access rules

- The jar has no `module-info` and no `Automatic-Module-Name` (the manifest has only OSGi
  headers). On the module path its **automatic module name is derived from the file name**:
  `sqlite-jdbc-3.54.1.0.jar` becomes `sqlite.jdbc`. So the file name is part of the pin. This is
  inferred from the JPMS naming rule and was not run.
- Under the toolchain review's `--illegal-native-access=deny`, `System.load` from this module needs
  `--enable-native-access=sqlite.jdbc`. On the class path it would need
  `--enable-native-access=ALL-UNNAMED`, which would also grant native access to the worker's test
  classes. That is rejected.
- No class references `sun/misc/Unsafe`. It requires `java.sql`, which pulls in `java.xml`,
  `java.logging` and `java.transaction.xa`. `slf4j` is optional; without it the driver logs
  through `java.util.logging` (inferred from the optional import).

### 4.4 Network, files and SQL surface

- **Network**: none by default. `SQLiteConnection.open` (lines 234-251) accepts <!-- allow-line-number: location in the reviewed upstream revision -->
  `jdbc:sqlite::resource:<name>`. If the name is not a class-path resource, it is tried as a
  `java.net.URL`, so `http:` and `jar:` work, and it is downloaded to `java.io.tmpdir`
  (`extractResource`, lines 279-330). This is the mechanism behind **CVE-2023-32697** (RCE when the <!-- allow-line-number: location in the reviewed upstream revision -->
  JDBC URL is attacker controlled; fixed in 3.41.2.2). Condition: the URL is fixed by our code.
- **Extension loading**: `ENABLE_LOAD_EXTENSION` is compiled in, but `enable_load_extension`
  defaults to `false` (`SQLiteConfig.java`:295) and is the only route to
  `sqlite3_enable_load_extension` (`NativeDB.c`:562).
- **Files outside the database**: the driver's own `backup <db> to <file>` and `restore <db> from
  <file>` statements (`ExtendedCommand.java`) and SQLite's `ATTACH` and `VACUUM INTO` write or
  read arbitrary paths. New database files get mode `0666 & ~umask`
  (`DEFAULT_FILE_PERMISSIONS=0666`).
- **The extra C functions.** Seven open PRs (`xerial/sqlite-jdbc` #1499, #1500, #1509, #1510,
  #1519, #1520, #1521, opened 2026-11-03 to 11-18) claim memory-safety fixes in exactly this
  native code. Their titles include "stop rightstr and charindex reading past the nul", "read mode
  and quartile values as 64-bit integers", "avoid signed overflow in square()" and "guard
  interrupt against a concurrent close". 3.54.1.0 already includes "bound strfilter output to the
  searched string bytes" (`87444aed81`). None is merged or released. **These were not verified.**
  Taken at face value, SQL that calls these functions can corrupt or read memory **inside the
  JVM**. That would bypass `--illegal-native-access=deny` for whoever writes that SQL, which is the
  worker. Condition 7.2.6 closes it by keeping them out of our SQL.

### 4.5 Alternatives considered (not reviewed)

- **Rebuild `libsqlitejdbc` ourselves** from the tagged source and a hash-checked amalgamation.
  This would remove the extension functions (drop the `perl` patch), the CentOS 5 compiler and the
  unpinned images, but it is a native build in our pipeline and its own review.
- **H2** (pure Java, what `ddd-by-examples/library` uses), as the toolchain review noted (§2.7).
  It needs no native access at all. Not reviewed here.

## 5. Advisories (GitHub Advisory Database, OSV, NVD, sqlite.org)

| Component (version in use) | Known advisories | Affects this version? |
|---|---|---|
| JUnit platform/jupiter/vintage/console/reporting 6.1.3 | GHSA-m43g-m425-p68x / CVE-2025-53103 (medium, 2025-07-01): Git credentials in Open Test Reporting XML | **No** (range 5.12.0 to 5.13.1; 6.1.3 also makes Git data a separate opt-in) |
| `junit:junit` 4.13.2 (shaded) | GHSA-269g-pwp5-87pp / CVE-2020-15250 (medium): `TemporaryFolder` world-readable | **No** (fixed in 4.13.1). Unused anyway with Vintage excluded |
| hamcrest-core 1.3, picocli 4.7.7, FastCSV 4.2.0, opentest4j 1.3.0, open-test-reporting 0.2.5, apiguardian 1.1.2 | none (OSV, GitHub; NVD has 0 for picocli) | — |
| `org.xerial:sqlite-jdbc` 3.54.1.0 | GHSA-6phf-6h5g-97j2 / CVE-2023-32697 (high): RCE via attacker-controlled JDBC URL | **No** (fixed in 3.41.2.2; OSV confirms by returning it for 3.41.0.0 and not for 3.54.1.0). NVD's CVE-2025-57141 is an RCE in the application rsbi-os that uses sqlite-jdbc; its description puts the bug in that application |
| SQLite 3.54.1 (bundled) | `sqlite.org/cves.html`: CVE-2026-119371 to 119379 and 119591, fixed in **3.54.0**; CVE-2026-11822/11824, fixed in 3.53.2; the 2025 CVEs, fixed in 3.49.1 to 3.52.0. CVE-2026-119586 concerns the CLI's `.recover`. CVE-2026-51296 to 51304 are "unreproducible … AI hallucinations" per sqlite.org | **None listed against 3.54.1.** Several of the fixed ones were in FTS3/FTS5, R-Tree and session code, all compiled into this build, which shows where future bugs will land |
| JUnit 5.14.5 (2026-11-27) | Its changes since 5.14.4: a `NamespacedHierarchicalStore` memory leak, build updates | No security fix that bears on 6.1.3 |

## 6. Use in CI and in the worker VM

Both jars and the two pre-extracted libraries are **inputs fetched and hash-checked before any
repository code runs**: on the VM host and again in the guest, and in CI in the same plain `run:`
step pattern as the JDK (toolchain review §3.2). A sketch for the lead, not a file in the
repository:

```sh
# Reviewed in docs/security/junit-sqlite-jdbc-review.md. A hash that stops matching is a new review.
set -euo pipefail
L="$RUNNER_TEMP/javalib"; mkdir -m 700 "$L"; cd "$L"
curl -fsSL --proto '=https' --tlsv1.2 -o junit-platform-console-standalone-6.1.3.jar \
  https://repo1.maven.org/maven2/org/junit/platform/junit-platform-console-standalone/6.1.3/junit-platform-console-standalone-6.1.3.jar
curl -fsSL --proto '=https' --tlsv1.2 -o sqlite-jdbc-3.54.1.0.jar \
  https://repo1.maven.org/maven2/org/xerial/sqlite-jdbc/3.54.1.0/sqlite-jdbc-3.54.1.0.jar
sha256sum --check --strict <<'SUMS'
e62b96ac475dbcde8599ea905d088f65d90778f86e259b856a49fa5c4ea256ec  junit-platform-console-standalone-6.1.3.jar
f8dce420a6016278497f4f0560f65602b9db858de141b541cf91a4644ebe4639  sqlite-jdbc-3.54.1.0.jar
SUMS
mkdir native
unzip -p sqlite-jdbc-3.54.1.0.jar org/sqlite/native/Linux/x86_64/libsqlitejdbc.so > native/libsqlitejdbc.so
printf '%s  %s\n' 9149f234a03da04caba72ce534dfa0f0e5b999ae8d03d630034be65f24c7b44c native/libsqlitejdbc.so \
  | sha256sum --check --strict      # VM: Linux/aarch64, 2deb5084...83ee
chmod -R a-w "$L"
echo "JLIB=$L" >> "$GITHUB_ENV"
```

The test run, extending the toolchain review's §2.5 condition 3. This was **not run**, and the
module list needs the first-run probe (7.3.2):

```sh
env -i PATH=/usr/bin:/bin HOME="$T" TMPDIR="$T" LANG=C.UTF-8 \
  "$JDK/bin/java" -ea -XX:+DisableAttachMechanism -XX:-UsePerfData \
    --illegal-native-access=deny --sun-misc-unsafe-memory-access=deny \
    --limit-modules java.base,java.logging,java.sql,jdk.httpserver \
    --module-path "$JLIB/sqlite-jdbc-3.54.1.0.jar" --add-modules sqlite.jdbc \
    --enable-native-access=sqlite.jdbc \
    -Dorg.sqlite.lib.path="$JLIB/native" -Dorg.sqlite.lib.name=libsqlitejdbc.so \
    -Djava.library.path="$JLIB/native" -Dorg.sqlite.tmpdir="$T/noexec" \
    -Djava.io.tmpdir="$T" -Djava.util.prefs.userRoot="$T" -Djava.util.prefs.systemRoot="$T" \
    -jar "$JLIB/junit-platform-console-standalone-6.1.3.jar" execute \
    --disable-banner --disable-ansi-colors --details tree --fail-if-no-tests \
    --include-engine junit-jupiter \
    --config junit.platform.reporting.open.xml.enabled=false \
    --config junit.platform.reporting.open.xml.git.enabled=false \
    --config junit.platform.listeners.uid.tracking.enabled=false \
    --config junit.platform.launcher.interceptors.enabled=false \
    --config junit.jupiter.extensions.autodetection.enabled=false \
    --config 'junit.platform.execution.listeners.deactivate=*' \
    --config junit.platform.reporting.output.dir="$T/reports" \
    --class-path "$T/out/test:$T/out/main" \
    --select-package <fixed list from the runner>
```

## 7. Conditions

### 7.1 JUnit (verdict 1)

1. **Exact pin.** Only `junit-platform-console-standalone-6.1.3.jar` at SHA-256 `e62b96ac...56ec`
   (SHA-512 `ba9f93c8...8a79`). The hash lives in the workflow and the VM provisioning, and is
   checked with `sha256sum --check --strict` before use. A mismatch is a new review, never a hash
   update. No other JUnit, AssertJ or Hamcrest artifact. Tests use `org.junit.jupiter.api.Assertions`
   only.
2. **Launch** exactly as §6, through the fixed runner in the protected path. `-jar` with the
   `execute` subcommand. No `--reports-dir`, no `--config-resource`, no `--color-palette`, no
   `--redirect-*` file outside `$T`, and no argument that starts with `@` or comes from the
   repository.
3. **Engines and listeners.** `--include-engine junit-jupiter` (no Vintage, no Suite). The six
   `--config` keys of §6 set explicitly. `jdk.jfr` stays out of `--limit-modules`.
4. **No repository resources on the class path.** The test class path is only `javac -d` output
   (javac copies no resources), and the gates fail on any `junit-platform.properties`,
   `META-INF/services/**` or `src/test/resources/**` in the repository. This keeps out planted
   configuration, listeners, `PostDiscoveryFilter`s, interceptors and extensions (§3.2, §3.3).
5. **Result check.** The runner accepts a run only when the exit code is 0 **and** the summary
   shows tests found = tests successful = the expected count, with 0 failed, 0 aborted and 0
   skipped. An aborted (assumption) or disabled test does not fail JUnit's exit code. The Java
   gates also fail on `@Disabled`, `Assumptions`, `@ExtendWith`, `@RegisterExtension`, any
   `org.junit.platform.launcher` import in tests, and `TestExecutionExceptionHandler`. A fixture
   with a failing test must turn the run red (the J02 lesson).
6. **Module access.** Test packages are `opens` only to the module that runs them: the unnamed
   module on the class path, as in §6, or `org.junit.platform.console.standalone` if the lead
   moves JUnit to the module path. This is the one allowed exception to the toolchain review's
   §2.5 condition 4, now for JUnit instead of an in-repo runner. JUnit's own reflection is
   confined to its jar.

### 7.2 sqlite-jdbc (verdict 2)

1. **Exact pin.** Only `sqlite-jdbc-3.54.1.0.jar` at SHA-256 `f8dce420...4639` (SHA-512
   `72a77c54...dbc7`), **under exactly that file name** (it sets the automatic module name
   `sqlite.jdbc`), plus one pre-extracted library: aarch64 `2deb5084...83ee` in the VM, x86_64
   `9149f234...b44c` in CI. Both are hash-checked at install, root-owned and read-only in the VM,
   and listed in the VM's SHA-256 manifest that the check runner verifies before each JDK command
   (toolchain review §1.4 condition 7). No slf4j or other driver jar.
2. **Native access for this module only.** The jar goes on the module path with
   `--add-modules sqlite.jdbc --enable-native-access=sqlite.jdbc`. Never on the class path, and
   never `ALL-UNNAMED`. `--illegal-native-access=deny` stays, so any JNI or FFM from other code still
   fails.
3. **Load from the pinned file and fail closed otherwise.** Set `-Dorg.sqlite.lib.path` to the
   pinned directory, `-Dorg.sqlite.lib.name=libsqlitejdbc.so`, `-Djava.library.path` to the same
   directory, and `-Dorg.sqlite.tmpdir` to a directory on a **`noexec`** per-check tmpfs. If step 1
   ever fails, the jar extraction (step 2) cannot map an executable file, and steps 3 and 4 find
   only the same pinned file. The runner's first-run probe (7.3.2) must show that
   `/proc/self/maps` contains the pinned path and that `$T/noexec` stays empty (no `sqlite-*.so`
   extracted, so no `uname` ran).
4. **Never set** `org.sqlite.osinfo.architecture` or `org.sqlite.lib.*` from anywhere but the
   runner. The `env -i` wrapper already removes `JAVA_TOOL_OPTIONS` and the like (toolchain review
   §1.4 condition 4).
5. **Fixed connection.** The JDBC URL is built by our code as `jdbc:sqlite:<path under $T>` or
   `jdbc:sqlite::memory:`. The gates fail on `:resource:`, `enable_load_extension`,
   `enableLoadExtension`, `load_extension`, and any `SQLiteConfig` or `Properties` passed to
   `DriverManager` other than the reviewed ones. Database files live only under the per-check
   directory, created with mode 0700 and `umask 077`.
6. **Fixed SQL surface.** The G3/G4 SQL gates (which read SQL for the Node port) also apply to the
   Java SQL. They fail on `ATTACH`, `DETACH`, `VACUUM INTO`, `backup … to`, `restore … from`,
   `PRAGMA` other than an allow-list, FTS3/FTS4/FTS5, R-Tree, `dbstat`, the session extension, and
   **every function name added by `extension-functions.c`** (§4.1). SQL is only string literals in
   `src/main`, never concatenated from input, so the gate can read all of it. Each rule gets a
   broken fixture.
7. **Platforms.** Only Linux aarch64 (VM) and Linux x86_64 (CI). Any other platform, a musl
   system or a different library from the jar is a new review.

### 7.3 Both

1. **Offline.** Both are fetched only by the hash-checked install step, never at test time. The VM
   has no network. In CI the network is technically open while repository code runs, as already
   accepted for the Node and Java tests (no secrets, read-only token).
2. **First-run negative controls**, before the first worker job:
   - JUnit: a planted `junit-platform.properties` and `META-INF/services` in a test fixture must be
     rejected by the gate. A test that calls `Assumptions.abort()` must fail the run. The run
     must write nothing outside `$T`.
   - sqlite-jdbc: a probe that opens `jdbc:sqlite::memory:` must load the pinned library (by
     `/proc/self/maps`). A second probe run with `org.sqlite.lib.path` pointing at an empty
     directory must **fail** to load (noexec tmp, no other copy). A JNI call from a test class
     must fail with `--illegal-native-access=deny`.
   - The final `--limit-modules` list (expected `java.base,java.logging,java.sql,jdk.httpserver`,
     with `java.xml` and `java.transaction.xa` pulled in by `java.sql`) is the smallest that passes
     these probes. `jdk.jfr` stays out.
3. **Scope.** This repository's CI and worker VM only. Never at application runtime outside them,
   and never on a developer machine.
4. **Lapse.** Expiry 2027-05-28, or earlier on any trigger below.

## Residual risk

1. **sqlite-jdbc's native code runs inside the JVM with the test's privileges.** About 1.1 MB of C
   per platform: SQLite (well fuzzed), the JNI glue and the extra functions (less scrutinised,
   with seven open memory-safety PRs). A bug in it is outside everything the JVM flags restrict.
   Containment is the VM's systemd unit and, in CI, a job with no secrets. Conditions 7.2.5 and
   7.2.6 shrink the reachable surface to the SQL we write.
2. **Weak build hygiene upstream.** The x86_64 library was compiled with GCC 4.1.2 (2008) on CentOS
   5, with no RELRO and no stack protector. The SQLite download is not hash-checked, the images
   are not digest-pinned and the actions are tag-pinned. The jar has no provenance, and the signing
   key lives in CI secrets. The source-id match and the run-artifact equality narrow this, but do
   not remove it.
3. **JUnit is large and reflective.** About 6.9 MB unpacked, bundling JUnit 4 and the Vintage engine
   we do not use. It has verified SLSA provenance and a long-standing maintainer key, so the
   residual risk is mostly in what test code can do, which is already the worker's code.
4. **Test-result integrity** rests on condition 7.1.4/7.1.5, not on JUnit: JUnit is designed to
   be extended by the code under test.
5. **Freshness.** JUnit 6.1.3 is from 2026-08-07, and 6.2.0 is in milestones. sqlite-jdbc 3.54.1.0
   is a month old, with 18 unreleased commits on `master`, among them "enforce read-only in
   `Statement.executeUpdate`" and "reject restore on a read-only connection" (neither has an
   advisory).

## Re-review if

- any pinned hash, file name, version or platform changes, patch releases included;
- a JUnit 6.1.x or 6.2.0 GA, or an sqlite-jdbc or SQLite release, is published with a security fix,
  or any of PRs #1499, #1500, #1509, #1510, #1519, #1520, #1521 is merged and released;
- an advisory appears for any component in §5;
- the standalone jar gains native code, an `Enable-Native-Access` or `Launcher-Agent-Class`
  manifest attribute, or a new `META-INF/services` entry, or a reporting listener becomes on by
  default;
- the code needs FTS, R-Tree, extension loading, `ATTACH`, backup or restore, or any SQL function
  outside the allow-list;
- the job gains a secret, a write token, or network access in the VM;
- sqlite-jdbc changes its loader order, the system properties of §4.2 or its signing key, or JUnit
  changes its signing key or stops publishing provenance.

## Adjacent findings (outside this file, not changed)

- **GHSA-m43g-m425-p68x's range looks mislabelled.** It names `junit-platform-reporting` versions
  ">= 5.12.0, <= 5.13.1", but that artifact's Maven versions in the JUnit 5.12 and 5.13 era were
  1.12.x and 1.13.x. A scanner matching Maven coordinates would then miss the affected releases.
  This is inferred from JUnit's 5.x versioning; it does not touch 6.1.3.
- **The toolchain review's §2.7** called sqlite-jdbc "the weaker choice" because of
  `--enable-native-access`. This review agrees and makes it workable, with the scope limited to
  module `sqlite.jdbc`. H2 stays the no-native alternative.
- The `.asc` key for sqlite-jdbc is described by its owner as "For GitHub Actions". It would be
  worth recording this key's fingerprint in our approved-tools list, so that a future key change
  is noticed.

## Could not verify

- **Nothing was run.** The JVM flags, the automatic module name, the `--limit-modules` set, the
  fail-closed loading under `noexec` and the console options are taken from source and
  documentation. Condition 7.3.2 tests them.
- **The seven open native PRs** were read by title only. Whether those bugs exist in 3.54.1.0 was
  not checked.
- **sqlite-jdbc's Java classes** were not rebuilt or compared with the source. Only the two Linux
  native libraries were traced to a build. The other 21 native libraries were not examined, since
  the conditions never load them.
- **JUnit's 2,135 entries** were grepped for capabilities, not read in full. The shaded versions of
  picocli (4.7.7) and FastCSV (4.2.0) come from `gradle/libs.versions.toml` at the tag, not from
  version strings in the classes.
- **The key cross-check for sqlite-jdbc** rests on a third party's trust record (`androidx`), as
  the project publishes no fingerprint.

## Sources

- Maven Central: `repo1.maven.org/maven2/org/junit/platform/junit-platform-console-standalone/`
  and `.../org/xerial/sqlite-jdbc/` (metadata, jar, pom, asc, checksums, `.module`); the module
  files of `junit-platform-console`, `junit-jupiter-params` and `junit-platform-reporting` 6.1.3.
- `keyserver.ubuntu.com`, `keys.openpgp.org`; `junit-team/junit-framework` `KEYS`;
  `androidx/androidx` `gradle/verification-metadata.xml` (lines 569, 697-700). <!-- allow-line-number: location in the reviewed upstream revision -->
- GitHub API: both repositories, releases, tags, workflows, `build-native.yml` run 40820302094
  and its artifacts, `ci.yml` run 40823754814, compare `3.54.1.0...master`, open PRs; attestations
  API.
- Source at `f59f60d2`: `OpenTestReportGeneratingListener.java`, `UniqueIdTrackingListener.java`,
  `LauncherConstants.java`, `LauncherConfigurationParameters.java`, `LauncherFactory.java`,
  `JfrUtils.java`, `HierarchicalOutputDirectoryCreator.java`, console `BaseCommand`,
  `ExecuteTestsCommand`, `ConsoleTestExecutor`, `TestDiscoveryOptionsMixin`, `AnsiColorOptionMixin`,
  Jupiter `Constants.java`, `gradle/libs.versions.toml`.
- Source at `2b39e1f8`: `SQLiteJDBCLoader.java`, `util/OSInfo.java`, `util/ProcessRunner.java`,
  `util/LibraryLoaderUtil.java`, `SQLiteConnection.java`, `SQLiteConfig.java`,
  `ExtendedCommand.java`, `core/NativeDB.java`, `core/NativeDB.c`, `Makefile`, `Makefile.common`,
  `docker/dockcross-arm64-lts`, `.github/workflows/{build-native,ci}.yml`.
- Advisories: GitHub Advisory Database (`/advisories?ecosystem=maven&affects=…`), repository
  security advisories, OSV `v1/querybatch`, NVD CVE API 2.0 keyword search,
  `sqlite.org/cves.html`, `sqlite.org/releaselog/3_54_1.html`.
- This repository: `docs/security/java-toolchain-review.md` and `docs/security/typescript-review.md`
  (branch `docs/issue-33-three-languages`).

## Outcome

Recommended to the owner:

- **JUnit 6.1.3 standalone: APPROVE-WITH-CONDITIONS** (§7.1, §7.3).
- **sqlite-jdbc 3.54.1.0: APPROVE-WITH-CONDITIONS** (§7.2, §7.3), with the residual native-code
  risk stated above.

The owner decides. If accepted, the lead records the decision and the pins in the decisions log
and the approved-tools list, and adds the gates of 7.1.4/7.1.5 and 7.2.5/7.2.6 with their broken
fixtures before the first Java worker job.
