---
title: "Security review: the Java toolchain for the P10 port (JDK, build tool, test runner, CI install)"
description: "Scope extension of the shipping-reference-platform reviews to Stig-Johnny/library-modular-monolith (D23, P10): a Java port of the pilot slice built and tested by the worker in its isolated Linux arm64 VM (repository code as `checker`) and in GitHub Actions on ubuntu-24.04 x64 (read-only, no secrets). The reviewed Temurin 25.0.5+8 is no longer approvable: OpenJDK's 2026-11-17 advisory lists ten CVEs affecting it, one an 8.1 remote code execution on x64 (java4shell), and Adoptium has shipped 25.0.5.1+2 with the fixes. Gradle 9.8.2 is affected by seven advisories published since its review, one critical. Recommended: Temurin 25.0.5.1+2 (both platforms, hashes and GPG signatures verified here), no build tool (javac, java and jar from the JDK, fixed commands the worker cannot edit), an in-repo JDK-only test runner, and a hash-checked tarball step in CI with no new action. The owner decides."
type: decision
date: 2026-11-28
status:   accepted (owner, 2026-11-28: "Approve both (Recommended)"); Temurin 25.0.5.1+2, no build tool, under the review's conditions
recommended: [
  "Eclipse Temurin JDK 25.0.5.1+2 linux-aarch64 (worker VM): OpenJDK25U-jdk_aarch64_linux_hotspot_25.0.5.1_2.tar.gz, 140,197,557 bytes, SHA-256 c37879e0d08eeb1baa69fcbb7758cd455b7b1c0ceab1e2a136ccb1713c530984",
  "Eclipse Temurin JDK 25.0.5.1+2 linux-x64 (CI): OpenJDK25U-jdk_x64_linux_hotspot_25.0.5.1_2.tar.gz, 141,362,230 bytes, SHA-256 760f91b22c3efc9bd1b64ff950598231be82928cc807e30691a0e7a2995a62c0",
  "No build tool: javac / java / jar from that JDK, run by fixed commands in a protected path",
  "Tests: an in-repo, JDK-only test runner (plain main + java -ea), like node:test for the Node port",
  "CI install: a plain run step (curl, sha256sum --check --strict, tar), no setup-java"
]
rejected: [
  "Temurin 25.0.5+8 (either platform): affected by CVE-2026-114938..114947 (OpenJDK advisory 2026-11-17)",
  "Gradle 9.8.2: affected by GHSA-3cfg-jpcr-gfp3 (critical) and six High advisories published 2026-11-10..19",
  "Gradle 9.9.x and Maven 3.9.x for this scope: not needed; each would be its own review",
  "actions/setup-java in this repository: not on the approved list, and not needed"
]
reviewer: "AI subagent (Claude Opus 5.5, claude-opus-5-5), fresh context, for the lead"
---

# Security review: the Java toolchain for the P10 port

## Scope

Decision D23 (`docs/decisions-log.md:37`) and plan row P10 (`docs/00-plan.md:50`) add a Java port of
the pilot slice, built by the worker under the same contracts and gates, with "the JDK and build
tool reviewed and pinned in the worker VM". It runs in two places:

- **The worker VM**: Ubuntu, Linux **arm64**, no internet except the metered model gateway;
  repository code runs as the unprivileged `checker` account in a fresh systemd unit per check
  (`docs/worker.md`, "Boundary").
- **CI**: GitHub-hosted `ubuntu-24.04` **x64**, `permissions: contents: read`, no secrets,
  SHA-pinned actions only (`.github/workflows/ci.yml`).

It never runs on a developer Mac. The port should use **no third-party libraries**, as ADR 0002
does for the Node port.

This review builds on five reviews in `Stig-Johnny/shipping-reference-platform/security/reviews/`,
all dated 2026-11-06: `jdk--eclipse-temurin--25.0.5+8.md` (Linux x64, CI only),
`jdk--temurin-macos-aarch64--25.0.5+8.md` (method model for a platform delta),
`gradle-distribution--gradle--9.8.2.md`, `github-action--actions-setup-java--6.2.0.md` and
`maven--junit-jupiter--6.0.3.md`. Facts that those reviews established and that have not changed
(publisher, signing key, licence, SLSA status, the setup-java code paths) are cited from them, not
re-derived.

## Method

On 2026-11-28, between 12:18 and 12:40 UTC:

- **Adoptium API** (`api.adoptium.net/v3/info/release_names`, `/v3/assets/release_name/...` for
  `os=linux`, `architecture=aarch64|x64`, `image_type=jdk`, `jvm_impl=hotspot`) and the **GitHub
  releases API** for `adoptium/temurin25-binaries` tags `jdk-25.0.5+8` and `jdk-25.0.5.1+2`.
- **Upstream**: `openjdk/jdk25u` compare `jdk-25.0.5-ga...jdk-25.0.5.1+2`, the tags, the
  `adoptium/jdk25u` tag `jdk-25.0.5.1+2_adopt`, the **OpenJDK vulnerability advisory of
  2026-11-17** (`openjdk.org/groups/vulnerability/advisories/2026-11-17`, risk-matrix table parsed
  from its HTML), and Adoptium's blog post `temurin-november-2026-cspu-java4shell` (raw from
  `adoptium/adoptium.net`).
- **Downloads**, into a new empty directory: the four Linux archives
  (x64 and aarch64, 25.0.5+8 and 25.0.5.1+2), each with its `.sig`, `.sha256.txt` and `.json`.
  For each archive:
  - SHA-256 recomputed with `shasum -a 256` and compared with `.sha256.txt`, the Adoptium API
    `package.checksum` and the GitHub asset `digest`;
  - GPG signature checked with `gpg --verify --status-fd 1` in a **fresh `GNUPGHOME`**, with key
    `3B04D753C9050D9A5D343F39843C48A565F8F04B` fetched from `keyserver.ubuntu.com`. **Negative
    control:** the x64 `.sig` against the aarch64 archive returned `BADSIG`;
  - contents listed with `tar -tzvf` (top-level directory, absolute or `..` entry names, setuid
    bits, symlink targets), and two text files read to stdout with `tar -xzOf`: `release` and the
    man pages `man/man1/java.1` and `javac.1`.
- **Gradle**: `services.gradle.org/versions/current`, the `gradle/gradle` security advisories
  API (affected ranges read per advisory) and its releases.
- **Maven Central metadata** for `maven-core`, `junit-jupiter-api` and
  `junit-platform-console-standalone`; the `actions/setup-java` releases and advisories APIs.
- **Local**: this repository's approved-tools list and the earlier internal reviews it builds on.

**Nothing downloaded was executed**: no `java`, no `javac`, no extraction to disk, no Gradle, no
Maven. The fresh keyring left no `gpg-agent` or `dirmngr` running (checked with `pgrep`).

## Verdicts (recommendations; the owner decides)

| # | Component | Verdict |
|---|---|---|
| 1a | **Temurin 25.0.5+8**, linux-aarch64 and linux-x64 (the reviewed release) | **REJECT.** Bytes verified, but ten CVEs from the 2026-11-17 advisory affect it (§1.1). Its own review's lapse condition ("when Adoptium publishes a Temurin 25 release fixing a vulnerability that affects 25.0.5+8") has fired, so the x64 approval in shipping-reference-platform has lapsed too |
| 1b | **Temurin 25.0.5.1+2**, linux-aarch64 (VM) and linux-x64 (CI) | **APPROVE-WITH-CONDITIONS (§1.4). Recommended.** A delta review of the same publisher, key and build scripts, with the CVE fixes |
| 2a | **Gradle 9.8.2** | **REJECT.** Affected by GHSA-3cfg-jpcr-gfp3 (critical) and six High advisories (§2.1) |
| 2b | Gradle 9.9.3 or Maven 3.9.16 | **Not reviewed; not recommended for this scope** (§2.2, §2.3). Each would be a new review, and neither is needed |
| 2c | **No build tool**: `javac`, `java`, `jar` from the reviewed JDK | **APPROVE-WITH-CONDITIONS (§2.5). Recommended** |
| 2d | Test framework: **in-repo JDK-only runner** | **APPROVE-WITH-CONDITIONS (§2.6). Recommended.** JUnit is not unavoidable |
| 2e | JUnit 6.1.x (`junit-platform-console-standalone`) | **Not reviewed.** An optional later upgrade, with its own review |
| 3a | **CI: plain hash-checked tarball step** | **APPROVE-WITH-CONDITIONS (§3.2). Recommended** |
| 3b | `actions/setup-java` in this repository | **REJECT for this scope (§3.1).** Not on our approved list, and it adds nothing over 3a |

---

## 1. The JDK

### 1.1 Why 25.0.5+8 cannot be reused

The brief asked to reuse 25.0.5+8 at its reviewed hashes. Its bytes check out (§1.3), but **the
release now has known, published vulnerabilities**.

- **A newer Temurin 25 GA exists.** `release_names` for `[25,26)` now lists `jdk-25.0.5.1+2`
  first. It was published on GitHub at **2026-11-18T19:34:09Z** by `eclipse-temurin-bot`. The
  x64 archive was uploaded at 2026-11-18T21:05:53Z and the aarch64 archive at
  2026-11-20T11:09:29Z.
- **The OpenJDK advisory of 2026-11-17** lists these vulnerabilities as fixed. It states: "The
  affected versions are 27.0.1.0.3, 25.0.5.0.3, 21.0.13.0.3, 17.0.21.0.3, 11.0.33, 8u512, and
  earlier". 25.0.5+8 is earlier than 25.0.5.0.3. From the risk matrix, every one of the ten has a
  bullet in the **25** column:

| CVE | Component | CVSS 3.1 |
|---|---|---|
| CVE-2026-114938 | hotspot/compiler | **8.1** |
| CVE-2026-114939 | security-libs/org.ietf.jgss | 7.4 |
| CVE-2026-114940 | security-libs/javax.net.ssl | 7.4 |
| CVE-2026-114941 | hotspot/compiler | 7.0 |
| CVE-2026-114942 | core-libs | 7.0 |
| CVE-2026-114943 | hotspot/runtime | 6.5 |
| CVE-2026-114944 | core-svc/java.lang.management | 5.9 |
| CVE-2026-114945 | core-libs/java.lang | 5.3 |
| CVE-2026-114946 | hotspot/compiler | 4.8 |
| CVE-2026-114947 | security-libs/javax.net.ssl | 3.7 |

- **CVE-2026-114938 is "java4shell".** Adoptium's post (2026-11-18): "A memory corruption
  vulnerability in OpenJDK 17 and later allows an unauthenticated remote attacker to achieve
  arbitrary code execution on x64 systems. The CPU on the affected system must support the
  AVX-512 VBMI instruction set". It names **JDK 25.0.5.1+2** as the Temurin 25 build with the fix,
  and offers `-XX:-UseBASE64Intrinsics` only as an interim mitigation. CI runs on x64. I did not
  check whether the ubuntu-24.04 runners' CPUs have AVX-512 VBMI. It does not matter: the other
  nine CVEs are not tied to a CPU feature.
- **The upstream delta** `jdk-25.0.5-ga...jdk-25.0.5.1+2` has 21 commits. Besides the two CA
  backports the 25.0.5+8 review already noted, they include libpng 1.6.59, FreeType 2.15.0,
  tzdata2026f and the security fixes ("Enhance Kerberos tickets", "Enhance TLS connections",
  "Enhance loop handling", "Enhance vector masks", "Base64 optimization improvements", "Enhance
  StringBuilder checks", and others). The changed files include
  `src/hotspot/cpu/x86/stubGenerator_x86_64.cpp`, `opto/loopnode.cpp`, `AbstractStringBuilder.java`
  and the `sun/security/ssl` handshake classes, plus the `emsign*` cacerts.

**Verdict 1a: REJECT** 25.0.5+8 on both platforms. Under its own condition, the existing
shipping-reference-platform approval for x64 has lapsed as well. That repository should hear it from
the lead; this review changes nothing there.

### 1.2 25.0.5.1+2: what it is (delta from the 25.0.5+8 reviews)

| Fact | linux-aarch64 | linux-x64 | Source |
|---|---|---|---|
| Asset | `OpenJDK25U-jdk_aarch64_linux_hotspot_25.0.5.1_2.tar.gz` | `OpenJDK25U-jdk_x64_linux_hotspot_25.0.5.1_2.tar.gz` | GitHub release `jdk-25.0.5.1+2` |
| Size | 140,197,557 bytes | 141,362,230 bytes | GitHub, API, local file |
| SHA-256 | `c37879e0d08eeb1baa69fcbb7758cd455b7b1c0ceab1e2a136ccb1713c530984` | `760f91b22c3efc9bd1b64ff950598231be82928cc807e30691a0e7a2995a62c0` | **four records agree** (below) |
| GPG | `VALIDSIG 3B04D753C9050D9A5D343F39843C48A565F8F04B`, signed 2026-11-18 | `VALIDSIG 3B04D753...F04B`, signed 2026-11-17 | local `gpg --verify` |
| `scm_ref` | `jdk-25.0.5.1+2_adopt` | same | API, `.json` |
| Source (`release` `SOURCE`) | `git:1513e3f76ff3` | same | `release` file in the archive |
| Build scripts (`BUILD_SOURCE`) | `temurin-build@8d9fd6fa96e5066571a13823b07c2934e5958d8b` | same | `release`, `.json` `buildRef` |
| Build host (`BUILD_INFO`) | Linux 6.8.0-147-generic | Linux 6.8.0-1070-azure | `release` |
| `java -version` text expected | `openjdk version "25.0.5.1" 2026-11-17 LTS` / `Temurin-25.0.5.1+2 (build 25.0.5.1+2-LTS)` | same | `.json` `full_version_output` |
| `LIBC` | `gnu` | `gnu` | `release` |

- **The four hash records agree** for each archive: the SHA-256 recomputed here, the
  `.sha256.txt`, the Adoptium API `package.checksum`, the GitHub asset `digest`, and also the
  `.json` `sha256` field.
- **Source trace.** `adoptium/jdk25u` commit `1513e3f76ff3526c24d7d8610b38872fd653ab1f`
  (2026-11-17T21:39:04Z) is "Merging jdk-25.0.5.1+2 into release_jdk25.0.5.1", and the annotated
  tag `jdk-25.0.5.1+2_adopt` exists there. Upstream `openjdk/jdk25u` has the tags `jdk-25.0.5.1+2`
  and `jdk-25.0.5.1-ga`. I did not diff Adoptium's fork against upstream.
- **Release is mutable** (`"immutable": false`), as with 25.0.5+8. The hash pin is therefore the
  approval, exactly as the owner's approved-tools list "GitHub Release Binaries" requires.
- **Archive contents, both platforms.** One top-level directory `jdk-25.0.5.1+2/`, with no absolute
  or `..` entry names and no setuid or setgid bits. There are 205 symlinks, all under `legal/`,
  each pointing at `../java.base/<file>`. There are 32 executables in `bin/`, among them `java`,
  `javac`, `jar`, `jshell`, `jwebserver`, `jdb`, `jcmd`, `jhsdb`, `jpackage`, `jlink`, `jstatd` and
  `rmiregistry`.
- **Modules** (`release` `MODULES`): the full JDK, including `jdk.httpserver`, `jdk.compiler`,
  `java.sql` (the API only, with no driver and no embedded database), `jdk.jshell`,
  `java.scripting`, `jdk.attach`, `jdk.jdwp.agent`, `jdk.jdi`, `java.instrument` and
  `jdk.management.agent`. It has no JSON API.
- **Still not reached:** SLSA provenance, a reproducibility attestation, AQAvit results and the
  SBOM. They are open as in the 25.0.5+8 reviews (§3 there). 25.0.5.1+2 is ten days old.
  Adoptium's tracking issue `adoptium/temurin#326` ("November 2026 Release Status per Platform,
  Version & Binary Type") was still open, last updated 2026-11-27.

### 1.3 25.0.5+8, the brief's question answered anyway

The brief asked to verify the 25.0.5+8 artifacts for both platforms:

- **linux-x64**: 141,341,188 bytes, SHA-256
  `68982529869257d0ee6b824ec5aa270ff8b118bb438670da0b97ebdab178d7fb`. This matches the existing
  review, and `VALIDSIG 3B04D753...F04B` (signed 2026-10-21) is the first recorded signature check
  of it; that review's condition 3 had left it to a human.
- **linux-aarch64**: 140,178,170 bytes, SHA-256
  `bb5b2ded252f21c6090cf780b0a408ad0d83bbb557e702955643557f13231880`. The four records agree, and
  `VALIDSIG` comes from the same key.

That changes nothing in verdict 1a: authentic bytes with known vulnerabilities.

### 1.4 Conditions for 25.0.5.1+2 (verdict 1b)

**Both places:**

1. **Only these two archives, at these hashes.** aarch64 `c37879e0...530984` in the VM, x64
   `760f91b2...a62c0` in CI. Check each against the value held in this review (and in the
   workflow or the VM's provisioning), not only against the downloaded `.sha256.txt`, with
   `sha256sum --check --strict`, before extraction. A mismatch is a new review, never a hash update.
2. **Signatures.** Both `.sig` files verified here (VALIDSIG primary key `3B04D753...F04B`, with a
   BADSIG negative control). The lead records that result in the approval. Any future archive needs
   the same check, and a signature from any other key stops it.
3. **Extraction.** `tar -xzf --no-same-owner` into a new empty directory, after `tar -tzf` shows
   only entries under `jdk-25.0.5.1+2/`. The tree is then **root-owned and read-only** in the VM
   (as TypeScript is at `/opt/library-worker/typescript`) and is never written: no `keytool
   -importcert` into its `cacerts`, and no CDS archive dumped into it.
4. **Every JDK command runs with a scrubbed environment** (`env -i` plus an explicit `PATH`,
   `HOME` and `TMPDIR` on the per-check tmpfs). The JDK reads options from the environment:
   - `JDK_JAVA_OPTIONS`, which "prepends its content to the options parsed from the command line"
     (`java.1`:293-300);
   - `JAVA_TOOL_OPTIONS` and `JDK_AOT_VM_OPTIONS` (`java.1`:5290-5296);
   - `JDK_JAVAC_OPTIONS` (`javac.1`:843);
   - `CLASSPATH`.

   None of these may reach a JDK command, and none may be settable from the repository. Tools are
   invoked by absolute path (`$JDK/bin/javac`), never through `PATH`, `JAVA_HOME` or the runner's
   preinstalled JDKs. ubuntu-24.04's `JAVA_HOME` and `JAVA_HOME_*_X64` point at bytes this review
   does not cover.
5. **Never `jshell`, `jwebserver`, `jdb`, `jcmd`, `jhsdb`, `jstatd`, `rmiregistry` or `jpackage`.**
   The approved tools are `javac`, `java` and `jar`, plus `javap` and `jdeps` for the gates if the
   lead wants them.
6. **Lapse.** The approval lapses when an archive's SHA-256 changes (a respin under the same name),
   or when Adoptium publishes a Temurin 25 release that fixes a vulnerability affecting 25.0.5.1+2.
   The next scheduled CPU is January 2027. Either case is a new delta review. Expiry: 2027-05-28.

**VM only:**

7. The archive is fetched on the host (the VM has no internet), hash-checked on the host and again
   in the guest, and unpacked root-owned and read-only (condition 3). At install, the provisioning
   writes a SHA-256 manifest of every file in the tree. The check runner refuses to start a JDK
   command unless `bin/java`, `bin/javac`, `bin/jar`, `lib/modules` and `lib/server/libjvm.so`
   match it, as it does for `tsc.js`. The VM's own verifier gains a check for this. Nothing from it
   runs on the host.
8. The first run records `bin/java -version`. It must equal `full_version_output` (§1.2).

**CI only:** see §3.2.

---

## 2. The build tool, and the test framework

### 2.1 Gradle 9.8.2: REJECT

Since the 2026-11-06 review, Gradle has published seven advisories that affect 9.8.2 (from the
`gradle/gradle` security-advisories API, with the ranges read per advisory):

| Advisory | Published | Severity | Affected 9.x | Summary |
|---|---|---|---|---|
| GHSA-3cfg-jpcr-gfp3 | 2026-11-10 | **critical** | 9.0.0 – 9.9.0 | Version catalog values run as code in generated accessors |
| GHSA-gqrr-4j89-5267 | 2026-11-10 | high | 9.0.0 – 9.9.0 | Gradle client trusts the content of the daemon registry |
| GHSA-pcp8-98xm-c6pr | 2026-11-10 | high | 9.0.0 – 9.9.0 | Daemon client trusts stale registry entries (port squatting) |
| GHSA-35pj-rg5r-8rpv | 2026-11-19 | high | 9.0.0 – 9.9.1 | Daemon registry briefly readable by other local users when created |
| GHSA-7f7r-77ff-fr6f | 2026-11-19 | high | 9.0.0 – 9.9.1 | Transitive snapshot dependencies skip dependency verification |
| GHSA-4mf6-7pm2-6wm8 | 2026-11-19 | high | 9.0.0 – 9.9.1 | SFTP repositories do not verify host keys |
| GHSA-99wf-vhq9-wm2x | 2026-11-19 | high | 9.0.0 – 9.9.1 | TestKit uses a predictable directory in the system temp dir |

The critical one bears directly on this threat model. A worker-written `gradle/libs.versions.toml`
is a data file a reviewer would read as inert, yet under 9.8.2 its values become compiled code. The
daemon-registry advisories bear on a VM where `worker` and `checker` are two local users.

The current release is 9.9.3 (buildTime 2026-11-27T14:04:14Z, released the day before this
review). Ten High or Critical Gradle advisories in eight weeks (October to November) is the signal
here, not a reason to bump.

### 2.2 What a build tool would add to this threat model (Gradle or Maven)

- **The build script is a program.** `build.gradle.kts` and `settings.gradle.kts` are Kotlin
  executed as the build user, with the file system, network and process execution. Gradle itself
  advises "Do not Run `./gradlew` on Untrusted Projects" (9.8.2 review, §7). The worker writes the
  repository, so any worker-editable build file is worker-written code that runs **before** the
  tests and outside whatever the test runner restricts.
  - Constraining it means making every build file a protected path, so that only the lead edits
    it. At that point the build tool's flexibility is unused.
  - Maven's `pom.xml` is declarative, but its plugins are code, and `.mvn/extensions.xml`,
    `.mvn/jvm.config` and `.mvn/maven.config` are read from the repository.
- **Resolution needs the network.** Even a zero-dependency Java build pulls the tool's own plugins:
  - for Gradle, the Kotlin DSL compiler is bundled, but plugins and the JUnit Platform launcher
    are not;
  - for Maven, `maven-compiler-plugin`, `maven-surefire-plugin`, `maven-jar-plugin`,
    `maven-resources-plugin` and their transitive JARs come from Central on first use.

  The VM has no internet. So the lead would pre-seed an offline cache (`--offline` / `-o`), and
  every JAR in it is third-party code needing review. Gradle has dependency verification
  (`verification-metadata.xml`); GHSA-7f7r shows its gaps. Maven 3.9 has only repository
  checksums, which are not a lockfile.
- **Daemons and user-home state.** Gradle starts a daemon that lives for 3 h idle unless
  `--no-daemon` is passed, and the 9.8.2 review notes that even then a single-use daemon is
  forked. It reads `~/.gradle/gradle.properties`, `~/.gradle/init.d/*` and `init.gradle(.kts)`,
  which are executable init scripts, and it keeps a daemon registry. Every one of those needs
  pinning down (`GRADLE_USER_HOME` on the tmpfs, no init scripts, `--no-daemon`,
  `org.gradle.daemon=false`). Maven reads `~/.m2/settings.xml`, which `actions/setup-java` writes
  on every run.
- **Wrapper.** `gradle-wrapper.jar` is a committed binary that downloads and runs the
  distribution. It needs its own hash check before every run and an empty `GRADLE_USER_HOME`,
  because the wrapper checks the distribution's SHA-256 only on first download (9.8.2 review,
  §10).
- **Telemetry.** Build Scans and Develocity are off unless a plugin or `--scan` turns them on, and
  the Maven equivalent is an extension. Each would need a protected-file rule and a network block
  anyway, since the VM's only exit is the model gateway.

### 2.3 Maven 3.9.16: not reviewed, not recommended

Maven 3.9.16 is the latest 3.9.x on Central; the `maven-core` metadata's `<latest>` is
`4.0.0-rc-7`, a release candidate. Its distribution was **not** reviewed here. It is also not
needed: Maven offers a conventional directory layout and Surefire, and both can be had without it
(§2.5, §2.6). An offline Maven build means reviewing and seeding the core plugins and their
transitive JARs, a review larger than the toolchain itself.

### 2.4 Plain `javac`: is it credible and idiomatic?

Yes, for a portfolio port whose point is "same diagrams, three languages", provided the project
looks like Java:

- `src/main/java` and `src/test/java` layout;
- **JPMS modules** (`module-info.java`) per bounded context: `catalogue`, `lending`, `commons`. The
  module system enforces at compile time and run time what ArchUnit and the G1 and G2 gates enforce
  for the Node port: unexported packages cannot be imported, and `requires` edges are the declared
  dependency graph. This is idiomatic modern Java, and arguably a stronger story than a build tool,
  because the module graph *is* the contract and the JDK checks it.
- `com.sun.net.httpserver` (module `jdk.httpserver`, present per `release`) for the J07 HTTP
  routes. `node:http` is the analogue.
- The Java extractor for P10 can use the JDK's own Compiler Tree API (`com.sun.source.*`, module
  `jdk.compiler`), so it needs no JavaParser. When the extractor runs over the original
  `ddd-by-examples/library`, it must **parse only**: never its Gradle build, its tests or its
  classes.
- ADR 0002's own wording applies: "This follows our security policy. It is not a claim that fewer
  packages is better engineering". The README should say the same for Java, and name what a team
  would adopt (Gradle or Maven, JUnit, ArchUnit) after review.

### 2.5 Conditions for "no build tool" (verdict 2c)

1. **The build is fixed commands owned by the lead, in a protected path** (`tools/java/` or the
   VM's `repo-tool`, alongside `tools/verify/**` in ADR 0005's protected list). The worker can
   neither edit them nor pass arguments to them. **No worker-editable build file exists**, not even
   a shell script or a `Build.java` run in source-launcher mode, because that is again
   worker-written code running before the gates. The same commands run in CI.
2. **Compile**:
   `env -i PATH=/usr/bin:/bin HOME="$T" "$JDK/bin/javac" --release 25 -proc:none -implicit:none
   -encoding UTF-8 -Xlint:all -Werror -d "$T/out" --module-source-path ... --module ...`.
   The source list and module names come from the runner, never from an `@argfile` in the
   repository.
   - `-proc:none` because, by default, "the class path is also searched for annotation processors"
     (`javac.1`:175-176). In JDK 25 processing is off unless some option configures it
     (`javac.1`:363-376), but the explicit flag keeps it off whatever else changes.
   - No `-processorpath`, no `-Xplugin`, and no `--add-exports` / `--add-opens` to JDK internals.
3. **Test run**:
   `env -i ... "$JDK/bin/java" -ea -XX:+DisableAttachMechanism -XX:-UsePerfData
   --illegal-native-access=deny --sun-misc-unsafe-memory-access=deny --limit-modules
   java.base,jdk.httpserver[,java.logging] -Djava.io.tmpdir="$T" -Djava.util.prefs.userRoot="$T"
   -Djava.util.prefs.systemRoot="$T" --module-path "$T/out" --module <tests>/<runner>`.
   All flags are documented in the shipped `java.1`:
   - `--illegal-native-access=deny` blocks JNI and restricted FFM calls from application code
     (`java.1`:515-538);
   - `--sun-misc-unsafe-memory-access=deny` ("throwing an UnsupportedOperationException on every
     usage", `java.1`:1144-1165);
   - `--limit-modules` limits "the universe of observable modules" (`java.1`:1134), which removes
     `jdk.compiler`, `jdk.jshell`, `java.scripting`, `jdk.attach`, `jdk.jdi`, `java.instrument`,
     `java.management` and `jdk.management.agent` from the test JVM. This is the closest Java
     analogue of Node's `--disallow-code-generation-from-strings`: no in-process compiler, no
     scripting engine, no agent loading;
   - `-XX:+DisableAttachMechanism` (`java.1`:2672) and `-XX:-UsePerfData`, which suppresses
     "the creation of the hsperfdata_userid directories" (`java.1`:2824-2831), so no
     `/tmp/.java_pid*` or `/tmp/hsperfdata_checker`.

   The flags' **effect** (as opposed to their documentation) was not tested here. The first VM run
   needs a negative control for each: a probe that tries JNI (`System.loadLibrary`), `Unsafe`,
   `ToolProvider.getSystemJavaCompiler()` and a self-attach, each of which must fail.
4. **What the JVM flags cannot stop is a gate's job.** `MethodHandles.Lookup.defineClass`,
   reflection, `ProcessBuilder` and `Runtime.exec` stay in `java.base`. The systemd unit already
   contains them (no network, no writable checkout, killed with its children). In addition, the
   Java gates (the Java counterpart of J03's "loading without an import" rule) fail on these in
   `src/main` and `src/test`:
   - `java.lang.reflect`, `MethodHandles`, `ClassLoader` and `defineClass`;
   - `ProcessBuilder` and `Runtime.exec`;
   - `System.load*`, `java.lang.foreign` and `sun.misc`;
   - `--add-opens`, and `module-info` `opens` to anything but the test runner.

   Each rule gets a broken fixture, as G1 to G8 have.
5. **Packaging**, if any, is `jar --create` by the same fixed runner. It is not needed for P10.

### 2.6 Is a test framework unavoidable? No (verdict 2d)

The JDK has no test framework. `assert` exists, but there is nothing like `node:test`. JUnit is
third-party. It is *idiomatic*, not *required*:

- **Recommended: an in-repo runner of about 100 to 150 lines**, written by the lead or under
  review, in a protected path. It provides a `@Test` annotation (our own type), discovers test
  classes in the test module through the module's own reflection, runs each method, records
  pass/fail with the source scenario (S1 to S26) and prints a framed, machine-checkable final
  result that the VM's check runner already requires. It runs with `java -ea` as above. Its use of
  reflection is the one allowed exception to §2.5 condition 4, confined to the runner's own
  package.
  - This mirrors the Node port exactly (only built-ins), keeps ADR 0002 intact, and needs no
    review beyond the JDK.
  - Its own correctness needs a fixture: a test class with a failing test must turn the run red.
    This is the J02 lesson of "a module-order test that could not fail".
- **Alternative, later**: JUnit 6.1.x through the single `junit-platform-console-standalone` JAR
  (6.1.3 is the latest on Central), run as `java -jar` with no build tool. It is what a reviewer
  expects to see in Java. It is a shaded JAR bundling the Platform, Jupiter, its launcher and
  third-party code (picocli, opentest4j, apiguardian), so it needs **its own review**; the
  shipping-reference-platform JUnit reviews cover 6.0.3 and 5.14.4 as separate JARs on a Gradle
  classpath, not this. It also needs the same conditions as there:
  `junit.jupiter.extensions.autodetection.enabled` and launcher interceptors never on, and no
  `junit-platform.properties` from the worker.
- **Not recommended**: JUnit through Gradle or Maven, because it brings all of §2.2 with it.

### 2.7 A gap the toolchain does not close: persistence

The Node port uses `node:sqlite` (ADR 0002 table) and gates G3 and G4 read its SQL. **The JDK
ships no database and no JDBC driver**: `java.sql` is the API only (§1.2 `MODULES`). A
zero-third-party Java port must therefore choose one of these:

- in-memory repositories plus our own file journal, which changes the G3 and G4 story;
- **one** reviewed driver. H2 is pure Java and is what the original `ddd-by-examples/library`
  uses. `xerial/sqlite-jdbc` bundles native libraries for many platforms and would need
  `--enable-native-access` (§2.5 condition 3), so it is the weaker choice.

This is a design decision for the owner, before P10's plan, and not part of this review.

---

## 3. How CI installs the JDK

### 3.1 `actions/setup-java`: REJECT for this repository

- **It is not on our approved list.** The "GitHub Actions (SHA-pinned)" table in
  the owner's approved-tools list lists `actions/checkout`, `actions/setup-python`,
  `actions/setup-node`, `actions/github-script`, `googleapis/release-please-action`,
  `cloudflare/wrangler-action`, `actions/upload-artifact` and `actions/download-artifact`, and no
  `setup-java`. Its v6.2.0 approval lives only in shipping-reference-platform's own review, for
  that repository.
- **v6.3.0 shipped on 2026-11-14**, so the reviewed `77dd5b2c…` is no longer the latest. That
  alone would not lapse its review. The GitHub Advisory Database returns no advisories for it.
- **That review's only approved mode is `distribution: jdkfile`.** There a trusted step has already
  downloaded and hash-checked the archive, and the action merely runs `tar` and sets `JAVA_HOME`
  (setup-java review §7). It also writes `~/.m2/settings.xml` and merges `~/.m2/toolchains.xml` on
  every run, which is state we do not want. It brings a node24 bundle with `minimatch` 10.2.6 (an
  advisory) and a `dist/` nobody rebuilt.
- With the hash check done in our own step, the action contributes one `tar` and two environment
  lines. The setup-java review itself names this as the alternative: "A plain `run:` step ... It
  needs no third-party code" (§9 there).

### 3.2 A plain, hash-checked tarball step: APPROVE-WITH-CONDITIONS (verdict 3a)

This is the pattern the owner's approved-tools list already defines under "GitHub Release Binaries (SHA-256-pinned,
in workflows)": "the approval is the hash: the workflow holds it and checks it with `sha256sum
--check --strict`. A hash that stops matching fails the job, and that is a new review, never a hash
update."

A sketch for the lead, not a file in the repository:

```yaml
      - name: Install the reviewed Temurin 25.0.5.1+2 (hash-checked; no action)
        run: |
          set -euo pipefail
          d="$RUNNER_TEMP/jdk"; mkdir -m 700 "$d"; cd "$d"
          curl -fsSL --proto '=https' --tlsv1.2 -o jdk.tar.gz \
            'https://github.com/adoptium/temurin25-binaries/releases/download/jdk-25.0.5.1%2B2/OpenJDK25U-jdk_x64_linux_hotspot_25.0.5.1_2.tar.gz'
          printf '%s  %s\n' 760f91b22c3efc9bd1b64ff950598231be82928cc807e30691a0e7a2995a62c0 jdk.tar.gz \
            | sha256sum --check --strict
          test -z "$(tar -tzf jdk.tar.gz | grep -v '^jdk-25\.0\.5\.1+2/')"
          tar -xzf jdk.tar.gz --no-same-owner
          chmod -R a-w jdk-25.0.5.1+2
          echo "JDK=$d/jdk-25.0.5.1+2" >> "$GITHUB_ENV"
```

Conditions:

1. **The hash lives in the workflow** and is checked before `tar` runs. A mismatch fails the job,
   and that is a new review.
2. **The job keeps** `permissions: contents: read` at job level and `permissions: {}` at workflow
   level, no secrets, `persist-credentials: false`, no `environment:`, and no cache step: no
   `actions/cache` and no restored JDK.
3. **Every later step calls `"$JDK/bin/javac"` and `"$JDK/bin/java"` by absolute path, under the
   §2.5 `env -i` wrapper.** It never calls `java` from `PATH`, and never uses `JAVA_HOME` or
   `JAVA_HOME_25_X64` (the runner's preinstalled copies are not covered). Do not append `$JDK/bin`
   to `GITHUB_PATH`.
4. **The download happens before any repository code runs.** In this job the checkout is the only
   earlier step. Repository code then runs with the network still technically open on a GitHub
   runner, which is accepted as it is for the Node tests today: CI holds no secrets and its token is
   read-only.
5. **One `.sig` check in CI is optional.** It needs `gpg` and a pinned key file in the repository;
   the hash pin already binds CI to the bytes whose signature was verified in this review. The
   lead's call.

---

## 4. Leanest recommended toolchain

| Piece | Choice | Third-party code added |
|---|---|---|
| JDK | Temurin **25.0.5.1+2**: aarch64 in the VM, x64 in CI, at the two SHA-256 values above | the JDK only |
| Build | `javac --release 25 -proc:none ... ` with JPMS modules per bounded context; fixed, protected commands; no build file in the repository | none |
| Tests | In-repo JDK-only runner, `java -ea` with the hardening flags of §2.5 | none |
| HTTP (J07) | `com.sun.net.httpserver` (`jdk.httpserver`) | none |
| Java extractor (P10) | Compiler Tree API (`jdk.compiler`), parse only | none |
| CI install | Plain `run:` step: curl, `sha256sum --check --strict`, `tar` | none |
| Persistence | **Open: owner decision** (§2.7) | none, or one reviewed driver |

This is one reviewed binary per platform and no build tool, wrapper, daemon, plugin cache or new
action. JUnit (§2.6) or Gradle 9.9.x and later can be added as separate reviews if the owner wants
the conventional stack for show.

## 5. Residual risk

- **Trust rests on Adoptium's CI and signing key.** There is no authenticated provenance, no
  reproducibility attestation for 25.0.5.1+2 and no AQAvit link, the same as for 25.0.5+8.
- **The release is ten days old** and its tracking issue was still open on 2026-11-27. A respin
  would change the hash and fail the check, which is the intended behaviour.
- **The JVM flags are documented, not tested.** The negative controls of §2.5 condition 3 are
  required before the first worker job.
- **Java gives repository code more reach than Node does by default** (reflection, `defineClass`,
  processes). Containment is the VM's systemd unit plus the §2.5 gates, not the JVM.

## 6. Not verified

- The JVM flags' effect, `java -version`, and anything else that needs running the JDK.
- Whether the ubuntu-24.04 runners' CPUs have AVX-512 VBMI (it does not change the verdict).
- The SBOMs, the full CVE descriptions behind the risk matrix, and a diff of `adoptium/jdk25u`
  against upstream at `1513e3f7`.
- The glibc floor of the Linux builds, against Ubuntu 24.04's glibc.
- The Gradle 9.9.3 and Maven 3.9.16 distributions and the JUnit console-standalone JAR: none of
  them reviewed (verdicts 2b and 2e).
- An OSV query for the JDK (deps.dev and OSV do not index JDK binaries; the 25.0.5+8 review notes
  this too).

## TL;DR

- **The JDK:** the reviewed Temurin 25.0.5+8 is out. The 2026-11-17 OpenJDK advisory lists ten CVEs
  that affect it, among them an 8.1 x64 remote code execution (java4shell). Approve
  **25.0.5.1+2** with conditions instead. Its aarch64 and x64 hashes and GPG signatures were
  verified here.
- **The build tool:** reject Gradle 9.8.2, which is affected by seven advisories, one critical. Use
  **no build tool**: `javac` and `java` from the JDK, run by fixed commands the worker cannot edit.
  Tests use an **in-repo runner that needs only the JDK**; JUnit is not unavoidable.
- **CI:** install the JDK with a **plain hash-checked tarball step**, not `actions/setup-java`, which
  is not on the approved list. One open owner decision remains: the JDK ships no database (§2.7).
