---
title: "ADR 0002: No third-party runtime packages; one reviewed dev tool"
status: accepted (Claude as owner, 2026-11-26; owner may overrule)
date: 2026-11-26
---

# ADR 0002: No third-party runtime packages; one reviewed dev tool

## Context

Our rule: no third-party code without a security review first. A typical Node stack (test runner,
ORM, web framework, architecture linter, clone detector) brings hundreds of transitive packages.

## Decision

At runtime, use only what ships with Node 24 LTS:

| Need | Built-in |
|---|---|
| TypeScript | Native type stripping (erasable syntax only: no `enum`, no `namespace`, no parameter properties) |
| Tests and coverage | `node:test`, `node:assert`, `--experimental-test-coverage` |
| Database | `node:sqlite` |
| HTTP | `node:http` |
| Architecture gates, clone detection, Mermaid parsing | Our own code in `tools/verify/` |

One dev dependency: **`typescript`**, one exact version, pinned with its integrity hash, after a
security review. It runs `tsc --noEmit --strict` and provides the parser the import-graph gate uses,
so the gate does not rely on regular expressions.

## Consequences

- `package.json` has **no** `dependencies` and exactly one `devDependency`.
- This follows our security policy. It is not a claim that fewer packages is better engineering: in
  a team we would review and adopt dependency-cruiser (imports) and jscpd (clones) instead of
  writing our own.
- A second candidate, the PostgreSQL driver `pg`, follows the same path: security review, then the
  owner's approval (P7).
- We write the gates ourselves, and each has a broken fixture. They are not small: after V-6, 6,479
  lines of gate code and 4,743 of gate tests against 9,119 app lines (the plan's V-2 budget). Zero
  third-party code is this experiment's constraint, not advice; a team would keep custom code only for
  the contracts, the neutral model and the comparer (D54).

## Amendment, 2026-11-27: a linter (D20)

The owner approved a second dev dependency, **`@biomejs/biome` 2.6.9** (linter and formatter),
after security reviews of it and of ESLint with typescript-eslint
([Biome](../security/biome-review.md), [ESLint](../security/eslint-review.md)). It is adopted on
or after **2026-12-01**, when the release is a week old and its advisories have been checked
again, under the review's conditions: exact pin and integrity, `npm ci --ignore-scripts`, the
platform binary run by path (never `npx`), only `biome lint`, `biome format` or `biome ci` with
`--config-path`, no plugins and no package `extends`, a protected `biome.json`, the worker VM and
CI only. Until then the strict `tsc` flags and gates G6 and G8 hold the standards.

## Amendment, 2026-11-28: the .NET and Java toolchains (D24)

For the .NET and Java ports (D23, ADR 0007) the owner approved, after fresh security reviews
([.NET](../security/dotnet-sdk-review.md), [Java](../security/java-toolchain-review.md)):

- **.NET SDK 10.0.404** (LTS), Microsoft's linux-arm64 and linux-x64 tarballs pinned by SHA-512,
  installed by a hash-checked download step (not `actions/setup-dotnet`), built offline with no build
  servers, no NuGet sources and locked, protected build configuration files.
- **Eclipse Temurin JDK 25.0.5.1+2** (LTS), SHA-256 pinned and GPG verified, installed the same way
  (not `actions/setup-java`), with **no build tool**: `javac` and `java` with fixed commands in a
  protected path.

Both run only in the worker VM and CI. A test framework and a database driver for each port are
separate decisions, each with its own review.


## Amendment, 2026-11-28: test and database packages for the .NET and Java ports (D27)

The owner approved four packages after fresh security reviews
([.NET packages](../security/nuget-mstest-sqlite-review.md),
[Java packages](../security/junit-sqlite-jdbc-review.md)):

| Port | Need | Package | Main conditions |
|---|---|---|---|
| .NET | Tests | **MSTest.TestFramework + MSTest.TestAdapter 4.5.3** on Microsoft.Testing.Platform (9-package locked closure) | Run with `dotnet exec`, a fixed command line, telemetry off, no `testconfig.json` or `.runsettings`, the expected test count checked |
| .NET | Database | **Microsoft.Data.Sqlite 10.0.15** with **SQLitePCLRaw.bundle_e_sqlite3 pinned to 2.1.14** (SQLite 3.54.0) | The default 2.1.13 ships SQLite 3.53.3 with ten CVEs. Native binary pinned by SHA-256; extension loading banned |
| Java | Tests | **JUnit console-standalone 6.1.3** (one jar, SHA-256 pinned) | Jupiter engine only, reporting listeners off, a fixed command, the expected test count checked |
| Java | Database | **xerial sqlite-jdbc 3.54.1.0** (SHA-256 pinned) | A pre-extracted, hash-checked native library (no temp-dir extraction or `uname` call), native access for that module only, a fixed URL, and gates that ban `ATTACH`, backup and restore, and extension loading |

So these ports have runtime packages. The Node port keeps none: this ADR's title still holds for it.
Each package is pinned by hash, served offline from a local feed or jar in the worker VM and CI,
and a new version needs a new review.
