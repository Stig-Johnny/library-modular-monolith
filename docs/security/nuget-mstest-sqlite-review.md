---
title: "Security review: the NuGet sets for the C#/.NET port (P9): MSTest 4.5.3 on Microsoft.Testing.Platform, and Microsoft.Data.Sqlite 10.0.15 with SQLitePCLRaw"
description: "Follows the .NET SDK 10.0.404 review (docs/security/dotnet-sdk-review.md). Set A, MSTest 4.5.3 (MSTest.TestFramework + MSTest.TestAdapter) on Microsoft.Testing.Platform 2.5.3: 14 package ids in the nuspec closure, 9 after the SDK's default package pruning for net10.0, all Microsoft, all author-signed by Microsoft and countersigned by nuget.org (except two pruned 2017 packages), no advisories. APPROVE-WITH-CONDITIONS: run the test app directly with `dotnet exec`, telemetry off (env vars exactly `1`/`true`), a fixed command line, no testconfig.json, TESTINGPLATFORM_* cleared. Set B, Microsoft.Data.Sqlite 10.0.15: as published it pulls SQLitePCLRaw 2.1.13, whose native e_sqlite3 is SQLite 3.53.3, affected by ten CVEs fixed in SQLite 3.54.0. APPROVE-WITH-CONDITIONS only with SQLitePCLRaw.bundle_e_sqlite3 pinned to 2.1.14 (SQLite 3.54.0): 6 packages after pruning. The SQLitePCLRaw packages are repository-signed only, and their native binaries are not built from any public commit. The owner decides."
type:     decision
date:     2026-11-28
status:   accepted (owner, 2026-11-28: "Approve all four (Recommended)"); both sets under the conditions in this review (D27)
recommended: ["MSTest.TestFramework 4.5.3 + MSTest.TestAdapter 4.5.3 (9-package locked closure), run with dotnet exec", "Microsoft.Data.Sqlite 10.0.15 + SQLitePCLRaw.bundle_e_sqlite3 2.1.14 (6-package locked closure; SQLite 3.54.0)"]
conditional: ["Microsoft.Data.Sqlite.Core 10.0.15 + SQLitePCLRaw.provider.sqlite3 2.1.14 over the OS libsqlite3.so.0 (3 packages, no vendored binary)"]
rejected: ["Microsoft.Data.Sqlite 10.0.15 with its default SQLitePCLRaw 2.1.13 (SQLite 3.53.3)", "SQLitePCLRaw.bundle_sqlite3 (stuck at 2.1.11)", "MSTest.Sdk", "dotnet test", "Microsoft.NET.Test.Sdk / VSTest mode", "--server, --dotnet-test-pipe, --enable-dynamic-extensions, testconfig.json"]
reviewer: "claude-opus-5-5 (fresh security reviewer, 2026-11-28, 12:46-13:15 UTC)"
---

# Security review: the NuGet sets for the C#/.NET port (P9)

**Scope.** The owner approved the .NET SDK 10.0.404 under conditions (`docs/security/dotnet-sdk-review.md`,
"the SDK review" below) and then chose:

1. **Set A, tests:** MSTest 4.x, referencing only `MSTest.TestFramework` and `MSTest.TestAdapter`,
   running on Microsoft.Testing.Platform (MTP) with telemetry opted out;
2. **Set B, storage:** SQLite through `Microsoft.Data.Sqlite` (SQLitePCLRaw and its native `e_sqlite3`).

Both run only in the two places the SDK review names: the isolated linux-arm64 worker VM (as the
unprivileged `checker`, offline, packages from a local hash-checked folder) and GitHub Actions
`ubuntu-24.04` x64 with no secrets. Never on a developer machine, never at runtime outside tests.
Out of scope and **not approved**: any other package, `dotnet test`, VSTest mode, `MSTest.Sdk`,
publishing, MTP extensions not in the closure below.

**Method.** Read-only. Versions and dependencies came from the nuspecs on
`api.nuget.org/v3-flatcontainer`; registration and catalog leaves gave publish date, `packageHash`
(SHA-512), size, listing, deprecation and vulnerability data; the search API gave owners. All 32
`.nupkg` files in scope (both sets, plus the alternatives) were fetched with `curl` into a new empty
directory and **never restored, extracted into a build, or executed**. For each one:

- SHA-512 recomputed (`hashlib`) and compared with the catalog `packageHash`, and size with `packageSize`;
- `.signature.p7s` parsed with `openssl cms -cmsout -print` (signature type from the
  `commitmentTypeIndication`: proofOfOrigin = author, proofOfReceipt = repository; countersignatures);
  the CMS signature verified with `openssl cms -verify` (and, for two, the chain against macOS system
  roots);
- the **signed content hash** (NuGet's hash of the package with the signature entry removed and the
  zip directory adjusted) recomputed with a small script and compared with the hash inside the
  signature. Negative controls: one flipped byte in a package gives MISMATCH; one flipped byte in the
  signed content gives `CMS_verify: content verify error`;
- `.props`/`.targets`/`.ps1` scanned for `Exec`, inline task factories, URLs and restore sources;
- for SQLitePCLRaw, the linux-x64 and linux-arm64 `libe_sqlite3.so` were read with `file`,
  `strings`, `llvm-objdump -p` (SQLite source id, compile options, compiler, `NEEDED`, glibc floor).

Behaviour was read in `microsoft/testfx` at the commit the MTP/MSTest 4.5.3 nuspecs name
(`0b1d8b5f7b2186835e2cf26292f3478f7cca087e`) and in `ericsink/SQLitePCL.raw` branch `maint_21`.
Pruning was read in the SDK 10.0.404 tarball already checked by the SDK review (`sdk/10.0.404/NuGet.targets:85-97`,
`packs/Microsoft.NETCore.App.Ref/10.0.15/data/PackageOverrides.txt`). Advisories: GitHub Advisory
Database (`gh api /advisories?ecosystem=nuget&affects=<id>`), OSV (`api.osv.dev/v1/querybatch` with
each exact version), NuGet registration `vulnerabilities`, sqlite.org `cves.html` and release logs,
Ubuntu's `sqlite3` changelog.

## Verdicts (recommendations; the owner decides)

| # | Set | Pin | Verdict |
|---|---|---|---|
| A | **MSTest 4.5.3 on MTP 2.5.3**: `MSTest.TestFramework` 4.5.3 + `MSTest.TestAdapter` 4.5.3 | 9-package locked closure, §2.1; run as `dotnet exec <Tests>.dll` | **APPROVE-WITH-CONDITIONS** (§6.1) |
| B | **Microsoft.Data.Sqlite 10.0.15 + `SQLitePCLRaw.bundle_e_sqlite3` 2.1.14** (direct pin; SQLite **3.54.0**) | 6-package locked closure, §2.2 | **APPROVE-WITH-CONDITIONS** (§6.2). Recommended over B-alt |
| B0 | Microsoft.Data.Sqlite 10.0.15 as published (SQLitePCLRaw **2.1.13**, SQLite **3.53.3**) | — | **REJECT**: ten SQLite CVEs published 2026-10-09 are fixed only in 3.54.0 (§4.2) |
| B-alt | `Microsoft.Data.Sqlite.Core` 10.0.15 + `SQLitePCLRaw.provider.sqlite3` 2.1.14 over the OS `libsqlite3.so.0` | 3 packages, no native code in packages | **APPROVE-WITH-CONDITIONS, not recommended** (§3.3) |
| — | `SQLitePCLRaw.bundle_sqlite3` | latest is 2.1.11 (2025-03-07), no 2.1.13/2.1.14 | **Not recommended** (stale; B-alt does the same with 2.1.14) |
| — | `MSTest.Sdk`, `dotnet test`, `Microsoft.NET.Test.Sdk`/VSTest, `--server`, `--dotnet-test-pipe`, `--enable-dynamic-extensions`, `testconfig.json`, any MTP extension package (TRX, crash/hang dump, retry, coverage, OpenTelemetry) | — | **NOT APPROVED** |

**Read this first.**

- **The closures are smaller than the nuspecs say.** SDK 10.0.404 turns package pruning on by
  default for a single-TFM `net10.0` project (`NuGet.targets:85-96`: `RestoreEnablePackagePruning`
  true when `SdkAnalysisLevel >= 10.0.100` and the TFM is `.NETCoreApp` 10.0+). The framework's prune
  list covers `System.Buffers` ≤ 5.0.0, `System.Memory` ≤ 5.0.0, `System.Numerics.Vectors` ≤ 5.0.0,
  `System.Runtime.CompilerServices.Unsafe` ≤ 7.0.0 and `System.Diagnostics.DiagnosticSource` ≤ 10.0.15
  (`PackageOverrides.txt`). So set A is **9** packages (not 14) and set B **6** (not 10). That pruned
  packages are neither downloaded nor written to `packages.lock.json` is **inference** from the
  property and NuGet's documented behaviour; no restore was run. The local feed should still hold only
  the 9 / 6 files, so a restore that wanted a pruned package fails loudly.
- **`TESTINGPLATFORM_EXITCODE_IGNORE` and `--ignore-exit-code` turn a red run green**
  (`Services/ExitCodeIgnorePolicy.cs:25`), and `testconfig.json` can supply command-line option
  defaults (`AggregatedConfiguration.cs:279-300`, `Microsoft.Testing.Platform.MSBuild.targets`
  copies `testconfig.json` to `<AssemblyName>.testconfig.json`). The check must clear the environment
  and forbid that file. This is the one new false-green path the framework adds.
- **Microsoft's own Microsoft.Data.Sqlite 10.0.15 ships a vulnerable SQLite.** It requires
  `SQLitePCLRaw.* >= 2.1.13`; NuGet picks the lowest, 2.1.13, whose `libe_sqlite3.so` reports source id
  `2026-06-26 20:14:12 d4c0e51e…` = **SQLite 3.53.3** (matches `sqlite.org/releaselog/3_53_3.html`).
  SQLitePCLRaw 2.1.14 (2026-10-13) carries **3.54.0** (`2026-10-09 15:46:58 be8d059e…`, matches
  `3_54_0.html`). Neither GitHub, OSV nor NuGet flags 2.1.13, so NuGetAudit would not catch this.
- **SQLitePCLRaw is the one non-Microsoft publisher**, and its provenance is the weakest link: no author
  signature (repository signature only), no git tag for 2.1.13/2.1.14, and the native binaries come from
  `ericsink/cb`, whose public repo has had no push since 2025-03-07 (§1, §3.1).

## 1. Trust signals

| Signal | Set A (MSTest / MTP) | Set B (Microsoft.Data.Sqlite / SQLitePCLRaw) |
|---|---|---|
| Source | `microsoft/testfx` (MIT), commit `0b1d8b5f…` in every testfx nuspec; `microsoft/vstest` `3364bfd9…` (ObjectModel); `Microsoft/ApplicationInsights-dotnet` `2faa7e8b…` | `dotnet/dotnet` VMR `8e0f8ed2312954727f8919d7d1c2f78b483b4ee7` (Microsoft.Data.Sqlite*, MIT); `ericsink/SQLitePCL.raw` (Apache-2.0, created 2014-04-10, 626 stars, pushed 2026-10-13), nuspec repository URL has **no commit** |
| nuget.org owners (search API, all `verified: true`) | MSTest.*, Microsoft.Testing.*: `dotnetframework, Microsoft, MSTestFramework`; ObjectModel: `+vstest`; ApplicationInsights: `AppInsightsSdk, Microsoft`; System.*: `dotnetframework, Microsoft` | Microsoft.Data.Sqlite*: `aspnet, dotnetframework, EntityFramework, Microsoft`; SQLitePCLRaw.{bundle_e_sqlite3, core, lib.e_sqlite3, provider.e_sqlite3}: `ericsink, SQLitePCLRaw`; `provider.sqlite3`, `bundle_sqlite3`: `SQLitePCLRaw` |
| Downloads | MSTest.TestFramework 524 M; MTP 379 M; ApplicationInsights 1.48 G | Microsoft.Data.Sqlite.Core 503 M; SQLitePCLRaw.core 556 M; lib.e_sqlite3 378 M |
| Release | MSTest 4.5.3 / MTP 2.5.3 published 2026-11-11 (17 days old), latest stable; ObjectModel 18.10.2 2026-11-10 | Microsoft.Data.Sqlite 10.0.15 2026-11-10 (same servicing release as SDK 10.0.404), latest 10.0.x (11.0.0 exists, for EF Core 11); SQLitePCLRaw 2.1.14 2026-10-13, latest 2.1.x (3.0.5 is the new major, not used by 10.0.x) |
| SQLitePCLRaw 2.1.x history | — | Branch `maint_21`: `f32a1de5e1` (2026-07-09) and `ca835d2150` (2.1.12), `0873d14f6d` "Update version number to 2.1.13" (2026-08-13), `a89750630f` "2.1.14" (2026-10-13). All unsigned commits by Eric Sink. **No tags `v2.1.13`/`v2.1.14`** (404); no GitHub release for either |
| Native build provenance | none (managed only) | `lib.e_sqlite3`'s nuspec takes the binaries from `$cb_bin_path$\e_sqlite3\linux\…` (`gen_lib_nuspecs/Program.cs:246-253`), i.e. a local build of `ericsink/cb` (created 2018, 19 stars). Public `cb` last pushed **2025-03-07**, before SQLite 3.53.3/3.54.0 existed, so the shipped binaries **cannot be tied to public source or CI**. 2.1.13 was built with `GCC (Ubuntu 13.3.0-6ubuntu2~24.04.1)`, 2.1.14 with `GCC (Debian 8.3.0-6)` (x64) / `8.3.0-2` (arm64): the build environment changed between two patch releases |
| Security process | MSRC (`SECURITY.md` in testfx and dotnet) | Microsoft.Data.Sqlite via MSRC; SQLitePCLRaw: GitHub issues, one maintainer |

## 2. Versions, closures, hashes, signatures

All registry SHA-512 values below were **recomputed and match** the catalog `packageHash` and size.
No package is unlisted; none has registry vulnerability data.

> **Amendment, 2026-11-29 (#50, review F2):** an earlier sentence here said that this SHA-512 is what
> `packages.lock.json` records as `contentHash`. That is wrong for signed packages, which all 15 are: NuGet's
> `contentHash` is the SHA-512 (base64) of the package without its `.signature.p7s` entry. The first locked
> restore refused hand-made lock files built from this table (NU1403). The committed lock files are the ones
> NuGet wrote in the worker VM from the 15 feed files checked against this table. The lead computed the 15
> content hashes again from the same files with a script of their own, which reads bytes only: SHA-512 over
> the archive up to the signature's local header, then every other central-directory record unchanged, then
> an end-of-central-directory record with one entry fewer, the smaller directory size and the signature's
> offset as the directory's start, then the archive comment. All 15 match NuGet's values. They are pinned in
> `REVIEWED_CONTENT` in `tools/verify/dotnet-build-files.ts`, which the conditions below now refer to. That
> gate checks that every package in a lock file is one of the 15 at its reviewed content hash; that each lock
> file lists exactly its set (6 for `Library`; 15 for `Library.Tests`, the 9 of §2.1 plus the 6 it gets
> through its project reference) is fixed by the SHA-256 pin of the whole lock file in the same gate.

### 2.1 Set A: MSTest 4.5.3 (net10.0)

The `net9.0` dependency group is the nearest for `net10.0` in every testfx package.

| Package | Version | Kept after pruning | SHA-512 (base64) | Licence | Signature |
|---|---|---|---|---|---|
| `MSTest.TestFramework` | 4.5.3 | yes (direct) | `eHQl2FJgnqZp8ZZ0301uiK5skd50Wpa2+VynaM2abmh717BdNoiJhJYS85WbocDZ3Z+h81H7vQPNjCVxreWH/Q==` | MIT | author + repo |
| `MSTest.TestAdapter` | 4.5.3 | yes (direct) | `v22AvGCgWvyveK2/xU3he/rxGAxrhvxIR72z0ovXJ9ryZkYEuMCcUCODL9CdGKm7dTKmH4AB+j7uH8V500PUew==` | MIT | author + repo |
| `MSTest.Analyzers` | 4.5.3 | yes | `8b9wF/4OuSntVj+FR+Ge/OvSstc0fkOPQmwnl1EW8Ancl1BZtoZER0NN9NElZKKHMXZd03U4OGeRiMxBKvgnMw==` | MIT | author + repo |
| `Microsoft.Testing.Platform` | 2.5.3 | yes | `cADNOF7mHYGKr/jF39/UV/JaDFQngvIhecbomendwt1gHk8RWsBpJJfaoOvVTBDMZr10WUkgeILqvF8xFHckBw==` | MIT | author + repo |
| `Microsoft.Testing.Platform.MSBuild` | 2.5.3 | yes | `NNzkYLR6ArsjHu8nF0hjlMc9rR8PxY8JywiGzOMBbiCH+spM92yDjW3RkYbTIk/7LqMsQv2H4efXOef5dLb1pw==` | MIT | author + repo |
| `Microsoft.Testing.Extensions.Telemetry` | 2.5.3 | yes | `NisfFBUecjmb5gfb47N1emKAJFtNlc176OUiSoQ4P044JyUZL3CR7/Z3+SF+u/qfdvVTtaDVj2Gf7NUJ3TSU0A==` | MIT | author + repo |
| `Microsoft.Testing.Extensions.TrxReport.Abstractions` | 2.5.3 | yes | `AdPj9v+2XTUoMtcnmpmTMR73jLmxXIBP2aBUsFcDzz/QyOm6JFU1CFRqzsycc9Oyfp0A0kaY+f+eayShvjDq7A==` | MIT | author + repo |
| `Microsoft.TestPlatform.ObjectModel` | 18.10.2 | yes | `j3c02NNoDvk4Gm1z3YuD1su5mqCxz9H+RBShk86mu5IX7ZHdGdlShxA3CQHRklyZ969evS/nm8ToKZsd8tHOyQ==` | MIT | author + repo |
| `Microsoft.ApplicationInsights` | 2.23.0 (2025-02-19) | yes | `3Ul7+tDGXlSk940qFkTz0IVNTNAd2DulBvjV1TY14oFSx8EyEN1d05hXgKqxRqdiDePrrq2O8SxvhwiGdsIVfw==` | MIT | author + repo |
| `System.Diagnostics.DiagnosticSource` | 5.0.0 | **pruned** (≤ 10.0.15) | `uiERi607Ni/EgHCMceI5No1LzL8rLg5cg1d9VCBdsmsWL0biS0+4RrZB6+gPT6NBeQsK7I5yWgl48BsWXjvd1w==` | MIT | author + repo; **deprecated** (Legacy, dotnet/announcements#217) |
| `System.Memory` | 4.5.4 | pruned | `js5UkesP4zK8GQ9Az3azvu4MX5ljJQNIYb4iH9sP8C/Vnk9wILPEofKaRX92/3bEyV1G04VV5PSMejvxcth5Zg==` | MIT (corefx URL) | author + repo |
| `System.Buffers` | 4.5.1 | pruned | `gNphWOVbm89+C15jebnPRaYykU8De1PFv1YJV24814IfeGGVa3PXRHDS0MLlbdI1pe9Mpv/n4ZK4INwtAjqv8g==` | MIT (corefx URL) | author + repo |
| `System.Numerics.Vectors` | 4.4.0 (2017) | pruned | `gdRrUJs1RrjW3JB5p82hYjA67xoeFLvh0SdSIWjTiN8qExlbFt/RtXwVYNc5BukJ/f9OKzQQS6gakzbJeHTqHg==` | MIT (corefx URL) | **repo only** (predates author signing) |
| `System.Runtime.CompilerServices.Unsafe` | 5.0.0 | pruned | `IyJsUDsGq+zuWpYEpuTdPavN+SH1XWqm2tK6scoSoAHHhmr1pt4BzJtKzlTlyO4dXC/Sndnf1+2j7Yb5s1+lnw==` | MIT | author + repo; **deprecated** (Legacy) |

The two deprecated packages and the repo-only one are all pruned, so none is used.

### 2.2 Set B: Microsoft.Data.Sqlite 10.0.15 with SQLitePCLRaw 2.1.14 (net10.0)

`Microsoft.Data.Sqlite` 10.0.15 has one dependency group (`.NETStandard2.0`): `Microsoft.Data.Sqlite.Core`
10.0.15, `SQLitePCLRaw.bundle_e_sqlite3` ≥ 2.1.13, `SQLitePCLRaw.core` ≥ 2.1.13. With a direct
`PackageReference` to `SQLitePCLRaw.bundle_e_sqlite3` 2.1.14, `provider.e_sqlite3` 2.1.14 requires
`core` ≥ 2.1.14, so `core` resolves to 2.1.14 (inference from NuGet's nearest-wins/lowest-applicable
rules; confirm in the committed lock file).

| Package | Version | Kept | SHA-512 (base64) | Licence | Signature |
|---|---|---|---|---|---|
| `Microsoft.Data.Sqlite` | 10.0.15 | yes (direct; metapackage, `lib/netstandard2.0/_._`) | `Tj+zwGHKyBat4qQktUjL/sNgFbNjNad3aAr9BOMSUUxbVfx/Dh7HpzjcoCc0PxoLfXn8l6vxFa5TJrKnD7hB4A==` | MIT | author (Microsoft) + repo |
| `Microsoft.Data.Sqlite.Core` | 10.0.15 | yes (`lib/net8.0`) | `eGkeotCCTox6XLG5s42KtschJlxmTJnPPzlmdvI8oc8Q4b4eL4Yku8Q39BtzQ04+etzaW34YbdqVsTL5y5zbGA==` | MIT | author + repo |
| `SQLitePCLRaw.bundle_e_sqlite3` | 2.1.14 | yes (direct pin) | `j/g9F8XbcmnNbrllJ9wTj3+CP2PjwKWFASgtrO8ClSPT3qQrAAwbhjUhHef3s4i4L4baIrJH5EPfbn1sRx/KHg==` | Apache-2.0 | **repo only** |
| `SQLitePCLRaw.provider.e_sqlite3` | 2.1.14 | yes (`lib/net6.0`) | `EERldz5SfCg2vJf/yaHstvuGSM9CD5rHSWq34fn3oyADLMInrlQ5qwkemmy2Cp0eEGvpl2awYFsfWhPS7PtLlA==` | Apache-2.0 | repo only |
| `SQLitePCLRaw.core` | 2.1.14 | yes | `vxQqUv9cJrqFcFTzufoRAG3eumjsyO/FEVcFlSRxp/Bf8D7Y7TTC2aFi0gPQJcccstNo4sliSN9/THCHDgIWuw==` | Apache-2.0 | repo only |
| `SQLitePCLRaw.lib.e_sqlite3` | 2.1.14 | yes (native, 18.7 MB nupkg, 37.7 MB unpacked) | `6oIc2tLdN5JFjHgm6Csa/NbKMfy2U0yww0VN5lO7u5K0dPC8Eo5MwPjZKpF4QHLrhAFpy67CBx1LuXArlQgDJw==` | Apache-2.0 | repo only |
| `System.Memory` | 4.5.3 | pruned | `cPzhWlLMdqrLrgXI6J4uOY0dMpA/Y/ZAp91KPldH8seoh9S/0i8qLkAnSQbPkWSN/RaXNPt8dOubT3JhQITh2w==` | MIT | author + repo |
| `System.Buffers` | 4.4.0 | pruned | `Ii2bedd4HVzddupdU35n3ygohUPlNn7MDimBOYcwWNce2NizQ1fCSaQJY1Tzv80aMqOGpVcU4wZr/Xe50xcTwg==` | MIT | repo only |
| `System.Numerics.Vectors` | 4.4.0 | pruned | (same file as §2.1) | MIT | repo only |
| `System.Runtime.CompilerServices.Unsafe` | 4.5.2 | pruned | `hMkdWxksypQlFXB7JamQegDscxEAQO4FHd/lw/zlSZU9dZgAij65xjCrXer183wvoNAzJic5zzjj2oc9/dloWg==` | MIT | author + repo |

For B-alt: `Microsoft.Data.Sqlite.Core` 10.0.15, `SQLitePCLRaw.core` 2.1.14, `SQLitePCLRaw.provider.sqlite3`
2.1.14 (`ckRRLNFHMrM/63Rxohbg6e6Mlxtl45kdhu9b6QuZ7rs1ZWld0/5o9bjYNfzHkRM/2wNSYZo8G+ZWkvXYFNE+4g==`,
repo only), plus the same pruned System.* packages.

### 2.3 Signatures

- **Author signatures** (all Microsoft packages except the two 2017 ones): leaf
  `CN=Microsoft Corporation, O=Microsoft Corporation`, issuer `DigiCert Trusted G4 Code Signing RSA4096
  SHA384 2021 CA1`, valid 2026-09-08 to 2027-12-03, SHA-256 fingerprint
  `9A:1B:13:1B:EE:06:05:43:30:56:A4:EA:38:15:47:8A:8E:17:79:61:A9:68:C6:C0:02:7C:10:93:D1:FE:B6:30`
  (MSTest, MTP, Microsoft.Data.Sqlite*). ApplicationInsights 2.23.0 used the earlier Microsoft leaf
  `56:6A:31:88:…:13:53` (valid 2023-07-27 to 2026-10-17, so expired now; a timestamped signature stays
  valid). The chain verifies against the macOS system roots (`openssl cms -verify -CAfile`).
- **Repository signatures/countersignatures:** `CN=NuGet.org Repository by Microsoft`, issuer the same
  DigiCert G4 CA, valid 2024-02-23 to 2027-05-18, fingerprint
  `1F:4B:31:1D:9A:CC:11:5C:8D:C8:01:8B:5A:49:E0:0F:CE:6D:A8:E2:85:5F:9F:01:4C:A6:F3:45:70:BC:48:2D`.
  The 2017 packages carry an older nuget.org repository certificate (`0E:5F:38:F5:…:15:7D`, expired
  2021-04-14, timestamped).
- **Every package's signed content hash (SHA-256) matches** the recomputed hash of the package
  without its signature (32/32; negative control MISMATCH).
- **SQLitePCLRaw has no author signature.** Its integrity rests on nuget.org's repository signature
  and the SHA-512 pin: it proves "this is what nuget.org received", not "this is what Eric Sink built".
  A `trustedSigners` policy can therefore only trust `nuget.org` (repository) with an `owners` list
  (`ericsink;SQLitePCLRaw;Microsoft;…`), not an author certificate.

## 3. Behaviour

### 3.1 Native `e_sqlite3` (SQLitePCLRaw.lib.e_sqlite3)

| | 2.1.13 (default of Microsoft.Data.Sqlite 10.0.15) | **2.1.14** (recommended) |
|---|---|---|
| SQLite | **3.53.3**, source id `2026-06-26 20:14:12 d4c0e51e4aeb9695…782c62` | **3.54.0**, source id `2026-10-09 15:46:58 be8d059e9a49089a…bcd5e3` |
| linux-x64 `libe_sqlite3.so` | 1,470,784 B, SHA-256 `b0f5c48026fedcf9f05cf31c6fadf9e1e001ca59cd85aa68b8b6814e52c18a07` | 1,455,640 B, SHA-256 `4dc77b4c5c49be108470ada98911a5db7af9be23e923fdc2d00e2b93f55d70ac` |
| linux-arm64 `libe_sqlite3.so` | 1,534,296 B, SHA-256 `707fff6b18c1f083158e7a543c8d2545d5485f547ffd96db29679a95f52878d5` | 1,486,240 B, SHA-256 `c51ff623bc85ef89f1c4cfb340cd76d256b47d4dbee00c13443a497b8c10e365` |
| Compiler | GCC 13.3.0 (Ubuntu 24.04) | GCC 8.3.0 (Debian 10) |
| glibc floor | `GLIBC_2.34` | `GLIBC_2.28` |
| `NEEDED` | `libc.so.6` (+ `ld-linux-aarch64.so.1` on arm64) | `libc.so.6` |

ELF shared objects, not stripped, `SONAME libe_sqlite3.so`, no RPATH. Compile options (same in both):
`THREADSAFE=1`, `DQS=0`, `DEFAULT_FOREIGN_KEYS`, `TEMP_STORE=1`, `MAX_MMAP_SIZE=0x7fff0000`,
`ENABLE_FTS3`, `FTS3_PARENTHESIS`, `FTS4`, `FTS5`, `RTREE`, `GEOPOLY`, `SESSION`, `SNAPSHOT`,
`PREUPDATE_HOOK`, `COLUMN_METADATA`, `MATH_FUNCTIONS`. **`OMIT_LOAD_EXTENSION` is not set**:
`sqlite3_load_extension` is compiled in. It is off at run time unless the code calls
`SqliteConnection.EnableExtensions(true)` / `LoadExtension` (condition B4). A portable (RID-less)
build copies every RID's native file into `bin/runtimes/` (about 38 MB unpacked package); it fits the
256 MB tmpfs but should be counted.

The `buildTransitive/net*/SQLitePCLRaw.lib.e_sqlite3.targets` files only add a `NativeFileReference`
for `browser-wasm`; no `Exec`, no task. The managed `batteries_v2` init is called by
`Microsoft.Data.Sqlite.Core` through reflection when the bundle is present (Microsoft's documented
behaviour; not read in source).

### 3.2 Microsoft.Testing.Platform at run time (testfx `0b1d8b5f`)

How a test app is built and run here: `MSTest.TestAdapter.targets` leaves `EnableMSTestRunner` false by
default, which means VSTest mode; **`<EnableMSTestRunner>true</EnableMSTestRunner>` plus
`<OutputType>Exe</OutputType>`** makes it an MTP application. `Microsoft.Testing.Platform.MSBuild`
then runs its `TestingPlatformEntryPointTask` (a compiled MSBuild task from
`_MSBuildTasks/netstandard2.0/Microsoft.Testing.Platform.MSBuild.dll`, Microsoft-signed package) to
generate `Main`, which calls every `TestingPlatformBuilderHook` item: MSTest
(`031F8871-…`), Telemetry (`98058041-…`, from `Microsoft.Testing.Extensions.Telemetry` props) and the
MSBuild extension (`8214564B-…`).

| Topic | Finding (file:line in testfx unless stated) |
|---|---|
| Telemetry | `Telemetry/TelemetryManager.cs:48-83`. Off when `TestApplicationOptions.EnableTelemetry` is false (default **true**, `Builder/TestApplicationOptions.cs:26`) **or** `TESTINGPLATFORM_TELEMETRY_OPTOUT` / `DOTNET_CLI_TELEMETRY_OPTOUT` is **exactly `"1"` or `"true"`** (`:60`, `:64`; `TRUE`, `yes` do not count). When off, a `NopTelemetryService` is used and no client is created. When on: `AppInsightTelemetryClient.cs:12-20`, instrumentation key `74cc1c9e-3e6e-4d05-b3fc-dde9101d0254` (the dotnet CLI's), ingestion `https://dc.services.visualstudio.com/`; string properties must be SHA-256-hashed unless allow-listed (`AppInsightsProvider.cs:57-73`, `:326-339`). Whether ApplicationInsights spools to disk offline was not read (its `CreateDefault` channel is in-memory by its own documentation: inference) |
| First-run notice | Only when telemetry is on: writes `~/.local/share/Microsoft/TestingPlatform/<app>.testingPlatformFirstTimeUseSentinel` (`TelemetryManager.cs:108-147`), unless `TESTINGPLATFORM_NOBANNER`/`DOTNET_NOLOGO` is `1`/`true` |
| Network | None from the platform itself besides telemetry, when run directly with no `--server`. `--server` (JSON-RPC, `--client-host`/`--client-port`: TCP), `--dotnet-test-pipe` and `--dotnet-test-transport`/`--dotnet-test-http-endpoint`/`--dotnet-test-http-token` (`CommandLine/PlatformCommandLineProvider.cs:45-55`) are what `dotnet test` and IDEs pass; none is passed by a fixed `dotnet exec` line |
| Pipes / listeners | Named pipes (`IPC/NamedPipeServer.cs`, `TESTINGPLATFORM_PIPE_DIRECTORY`, `TESTINGPLATFORM_TESTHOSTCONTROLLER_PIPENAME`) are used only by the test-host controller (an out-of-process extension: crash/hang dump, env-var providers, none in this closure) and the `dotnet test` protocol. With this closure and no such options, the app runs in one process (inference from which extensions register controllers) |
| Dynamic extensions | `--enable-dynamic-extensions` (`PlatformCommandLineProvider.cs:41`, RFC 023) loads assemblies named by a JSON manifest next to the app. Off by default. Forbidden (C7) |
| Files written | `TestResults/` is created (`Configurations/AggregatedConfiguration.cs:26`, `:327-349`) under the results directory; logs only with `--diagnostic` or `TESTINGPLATFORM_DIAGNOSTIC*`. **No TRX** (`Microsoft.Testing.Extensions.TrxReport` is not in the closure, only its Abstractions) and **no crash or hang dumps** (`Microsoft.Testing.Extensions.CrashDump`/`HangDump` not in the closure) |
| Exit code | `Helpers/ExitCodes.cs`: 0 success, 2 a test failed, 8 **zero tests** (fails by default), others non-zero. **`TESTINGPLATFORM_EXITCODE_IGNORE` / `--ignore-exit-code` make chosen codes return 0** (`Services/ExitCodeIgnorePolicy.cs:25`); `--minimum-expected-tests` exists to make a too-small run fail |
| Config file | `testconfig.json` in the project dir is copied by `ConfigurationFileTask` (MSBuild task) to `<AssemblyName>.testconfig.json`; it can carry `commandLineOptions` defaults (`AggregatedConfiguration.cs:266-300`) and MSTest settings |
| Other env vars it reads | `TESTINGPLATFORM_HOTRELOAD_ENABLED`, `…_LAUNCH_ATTACH_DEBUGGER`, `…_WAIT_ATTACH_DEBUGGER` (would hang), `…_DEFAULT_HANG_TIMEOUT`, `…_DEADLINE*`, `TRACEPARENT`/`…_OTEL_*`, `DOTNET_WATCH`, `TESTINGPLATFORM_DOTNETTEST_*` (`Helpers/EnvironmentVariableConstants.cs`). A cleared environment removes them all |

**Can `dotnet test` be avoided? Yes.** An MTP test project is an ordinary executable; with
`UseAppHost=false` (SDK review C5) it runs as `dotnet exec <artifacts>/bin/<Tests>/release/<Tests>.dll
<options>`, and its exit code is the result. This keeps the SDK review's rule "never `dotnet test`".
(That `dotnet exec` of an MTP app needs nothing from `dotnet test` is documented by Microsoft and
consistent with the generated `Main`; it was not run.)

**Can `MSTest.TestAdapter` be dropped? No.** `MSTest.TestFramework` holds only the attributes and
`Assert`; the adapter package holds the MSTest engine (`MSTest.TestAdapter.dll`,
`MSTestAdapter.PlatformServices.dll`) and the `TestingPlatformBuilderHook` that registers MSTest as
the MTP test framework, and it is what depends on MTP. Without it there is no runner. What *can* be
kept out at run time is the telemetry extension: set `<GenerateTestingPlatformEntryPoint>false`
and write a small `Main` that calls only MSTest's hook and passes
`new TestApplicationOptions { EnableTelemetry = false }`; then the AppInsights client is never
registered even if the env vars are missing. Its DLLs are still restored and copied. (Removing
`Microsoft.Testing.Extensions.Telemetry` from restore with `ExcludeAssets`/`PrivateAssets` was not
verified and is not recommended.)

### 3.3 B-alt: the OS `libsqlite3` instead of a vendored binary

- `SQLitePCLRaw.provider.sqlite3` 2.1.14 `[DllImport("sqlite3")]`
  (`src/SQLitePCLRaw.provider.sqlite3/Generated/provider_sqlite3_funcptrs_notwin.cs:44-46`, `:1544`).
  On Linux, .NET probes `libsqlite3.so`, which Ubuntu ships only in `libsqlite3-dev`; the runtime
  package has `libsqlite3.so.0`. So B-alt needs either `libsqlite3-dev` or a
  `NativeLibrary.SetDllImportResolver` mapping `sqlite3` → `libsqlite3.so.0`, plus a manual
  `SQLitePCL.raw.SetProvider(new SQLite3Provider_sqlite3())` (Microsoft.Data.Sqlite.Core finds no
  bundle). `SQLitePCLRaw.bundle_sqlite3`, which would do the SetProvider, stopped at 2.1.11.
- Gains: 3 packages, no native code from a package, the library is built by Canonical from source
  and delivered through the GPG-signed archive.
- Costs: the SQLite version is whatever apt has, different in the VM and CI and changing with the
  runner image, so it cannot be pinned by hash. Ubuntu 24.04 (`noble`) has `3.45.1-1ubuntu2.11`
  (Updates, 2026-11-24); its last **security** upload is `2.8` (2026-09-03, CVE-2026-39113), before the
  ten SQLite CVEs of 2026-10-09, and the changelog shows no fix for them (whether Ubuntu judges them
  to affect 3.45.1 was not checked: the Ubuntu CVE tracker did not answer). So B-alt is not more
  patched today, and it adds a resolver and an apt dependency to the review surface.

**Recommendation: B (bundled `e_sqlite3`, SQLitePCLRaw 2.1.14).** It is the owner's choice, identical
bytes in VM and CI, pinned by SHA-512 in the lock file, newer than both distros' SQLite, and its weak
provenance matters little here: the native library runs in the same sandbox as worker-written test
code, which can already run anything as `checker`. Use B-alt if the owner prefers "no vendored native
code" over a pinned, current SQLite.

### 3.4 Build-time code the packages add

`.props`/`.targets` in both sets contain no `Exec`, no inline task factory, no restore sources, no
download (URLs appear only in comments). Build-time code that does run: the two MTP MSBuild tasks
(entry point, config file) inside MSBuild; **`MSTest.Analyzers`** (Roslyn analyzers, inside the
compiler). `MSTest.Analyzers` also ships `tools/install.ps1`, which PackageReference never runs.
All of it is Microsoft-signed package content, inside the sandbox.

## 4. Security history

### 4.1 Packages

| Source | Result |
|---|---|
| GitHub Advisory Database (`ecosystem=nuget`, `affects=<id>`) | **0** for every id in both sets, except `SQLitePCLRaw.lib.e_sqlite3`: **GHSA-2m69-gcr7-jv3q** (CVE-2025-6965, high, 2025-07-15, "vulnerable dependency on SQLite", range `<= 2.1.11`, no patched version recorded). 2.1.13/2.1.14 are outside the range |
| OSV (`querybatch`, each exact version, 32 queries) | **no vulns** for any |
| NuGet registration `vulnerabilities` | none for any version in scope |
| Deprecation | `System.Diagnostics.DiagnosticSource` 5.0.0, `System.Runtime.CompilerServices.Unsafe` 5.0.0 (Legacy). Both pruned |

### 4.2 SQLite itself (sqlite.org `cves.html`, release logs)

- **Ten CVEs fixed in 3.54.0 (2026-10-09)**: CVE-2026-119371/119376/119591 (stack exhaustion, limits
  bypass), CVE-2026-119372 (FTS3 + `FTS3_PARENTHESIS` use-after-free), CVE-2026-119373/119374 (FTS5
  heap overflows), CVE-2026-119375 (WAL uninitialised memory read), CVE-2026-119377 (authorizer
  bypass), CVE-2026-119378 (R-Tree use-after-free), CVE-2026-119379 (session `changeset_apply` heap
  overflow). The e_sqlite3 build enables FTS3/FTS3_PARENTHESIS/FTS5/RTREE/SESSION, so **3.53.3
  (SQLitePCLRaw 2.1.13) is affected; 3.54.0 (2.1.14) is not.** Exploiting them needs attacker SQL or
  an attacker database file; here both come from repository code that already runs in the sandbox, so
  the practical risk is low, but a known-vulnerable pin in a public portfolio repo is avoidable.
- 3.54.1 (2026-10-16) fixes a heap overflow on **32-bit builds only**; linux-x64/arm64 are 64-bit.
- 3.53.6, 3.50.8, 3.44.7 (2026-11-13, branch releases) have no release log yet; no SQLitePCLRaw 2.1.x
  carries them. Re-check at the next SQLitePCLRaw release (trigger, §6.3).

### 4.3 MSTest / MTP

No GHSA or OSV entry for any MSTest, MTP, ObjectModel or ApplicationInsights package. The testfx repo
has no published repository advisory affecting 4.5.3 (none returned by the advisory API for these ids).

## 5. How the risks are made false

| Threat (one sentence) | What makes it false |
|---|---|
| A different package, or different bytes, is restored than the ones reviewed | `packages.lock.json` committed; restore with `--locked-mode` (or `RestoreLockedMode=true`); `contentHash` values equal the reviewed content hashes (amendment in §2); the local feed holds exactly the 9 + 6 reviewed `.nupkg` files, checked by SHA-512 before use (VM: on the host and again in the guest) |
| Restore reaches nuget.org or another source | `NuGet.Config` with `<clear/>` and one `<add>` for the local folder; `<packageSourceMapping>` mapping `*` to it; `--configfile` on the CLI; `Restore*` properties forbidden by the gate (SDK review C8) |
| A tampered package with a valid hash in a tampered lock file | `signatureValidationMode=require` with `trustedSigners`: `<repository name="nuget.org" serviceIndex="https://api.nuget.org/v3/index.json">` with certificate fingerprint `1F4B311D9ACC115C8DC8018B5A49E00FCE6DA8E2855F9F014CA6F34570BC482D` (and the 2018 one `0E5F38F5…157D` only if a repo-only 2017 package is ever kept) plus `<owners>`; and the author `Microsoft` `9A1B131BEE060543…D1FEB630`. Lock file under the protected paths (ADR 0005) |
| Test-platform telemetry leaves the CI runner | `TESTINGPLATFORM_TELEMETRY_OPTOUT=1` and `DOTNET_CLI_TELEMETRY_OPTOUT=true` (both accepted values) in the job env and the VM unit; defence in depth: hand-written `Main` with `EnableTelemetry = false` and no telemetry hook. VM: no network anyway |
| A failing run reports green | Check runs `env -i` with an explicit allow-list (no `TESTINGPLATFORM_*` except the opt-out and `NOBANNER`); fixed argv `dotnet exec <dll> --results-directory <tmp> --no-banner --minimum-expected-tests <N>`; `testconfig.json`/`*.testconfig.json`/`*.runsettings` forbidden by the gate; result = process exit code, 0 only |
| A listener or pipe is opened | No `--server`, `--client-*`, `--dotnet-test-*`, `--enable-dynamic-extensions` (fixed argv); no controller extensions in the closure; VM unit already denies network |
| SQLite memory-safety bugs | SQLitePCLRaw 2.1.14 (3.54.0) pinned directly; no `EnableExtensions`/`LoadExtension` call (gate grep) |
| State persists between checks | SDK review C4: fresh `HOME`, `DOTNET_CLI_HOME`, `NUGET_PACKAGES`, `TMPDIR` per check; `--results-directory` on the tmpfs |

> **Amendment, 2026-11-28 (ratified by the sandbox security review, round 1, F2):** Microsoft.ApplicationInsights 2.23.0
> is author-signed by the earlier Microsoft leaf `566A31882BE208BE4422F7CFD66ED09F5D4524A5994F50CCC8B05EC0528C1353`
> (section 2.3), so the trusted-signer list above would refuse a package this review approves. The VM's NuGet.Config
> also trusts that one certificate, which is narrower than adding `Microsoft` to the repository entry's owners.

## 6. Conditions

### 6.1 Set A (MSTest 4.5.3)

1. **Exactly these direct references** in the one test project: `MSTest.TestFramework` 4.5.3 and
   `MSTest.TestAdapter` 4.5.3 (`PackageReference` with `Version` only). Not `MSTest`, not
   `MSTest.Sdk`, not `Microsoft.NET.Test.Sdk`, no other MTP extension.
2. **Lock file and feed:** `RestorePackagesWithLockFile=true` in the locked root
   `Directory.Build.props`; `packages.lock.json` committed and protected; restore with `--locked-mode`;
   the lock file lists exactly the 9 packages of §2.1 (plus Set B's 6 when the test project references the
   production project), each with its reviewed content hash (amendment in §2: the gate checks each package
   and hash, and its pin of the whole lock file fixes the set); the local feed holds exactly those files.
3. **NuGet.Config** as in §5 (`<clear/>`, one local source, source mapping, `signatureValidationMode=require`,
   trusted signers). Keep `-p:NuGetAudit=false` (audit is done by this review; the feed has no
   vulnerability data).
4. **Project properties:** extend the SDK review's C8 allow-list by `EnableMSTestRunner=true`,
   `OutputType=Exe`, and (if the hand-written `Main` is used) `GenerateTestingPlatformEntryPoint=false`;
   extend the `ItemGroup` allow-list by `PackageReference` to the ids above with an exact `Version`.
   Nothing else (no `TestingPlatform*` items, no `TestingPlatformCommandLineOptionDefault`, no
   `ExcludeAssets` tricks).
5. **Run directly, never `dotnet test`:** build per SDK review C5, then
   `dotnet exec <tmp>/bin/<Tests>/release/<Tests>.dll --results-directory <tmp>/TestResults --no-banner --minimum-expected-tests <N>`,
   where `N` is a protected constant updated with the tests. Exit code 0 is the only pass.
6. **Environment:** start from an empty environment; set `DOTNET_CLI_TELEMETRY_OPTOUT=true`,
   `TESTINGPLATFORM_TELEMETRY_OPTOUT=1`, `TESTINGPLATFORM_NOBANNER=1`, `DOTNET_NOLOGO=true` plus the
   SDK review's variables; no other `TESTINGPLATFORM_*`, no `TRACEPARENT`, no `DOTNET_WATCH`.
7. **Gate additions** (with fixtures that must fail): forbid `testconfig.json`, `*.testconfig.json`,
   `*.runsettings`, `*.extensions.json`/dynamic-extension manifests, and any argv in scripts containing
   `--ignore-exit-code`, `--server`, `--dotnet-test`, `--enable-dynamic-extensions`, `--config-file`.
8. **Recommended, not required:** the hand-written `Main` (≈10 lines, protected path) that registers
   only MSTest and sets `EnableTelemetry = false`, so telemetry is off by code as well as by env.

### 6.2 Set B (Microsoft.Data.Sqlite 10.0.15)

1. **Direct references:** `Microsoft.Data.Sqlite` 10.0.15 **and** `SQLitePCLRaw.bundle_e_sqlite3`
   **2.1.14** (the second one exists only to lift SQLitePCLRaw off 2.1.13). (Equivalent and one package
   smaller: `Microsoft.Data.Sqlite.Core` 10.0.15 + `SQLitePCLRaw.bundle_e_sqlite3` 2.1.14.)
2. **Lock file:** exactly the 6 packages of §2.2, each with its reviewed content hash (amendment in §2: the
   gate checks each package and hash, and its pin of the whole lock file fixes the set); any
   `SQLitePCLRaw.*` at 2.1.13 in the lock file fails the gate.
3. **Same NuGet.Config, feed and signature policy** as A; the trusted repository signer must list
   owners `ericsink;SQLitePCLRaw` (they have no author signature).
4. **Native file check:** after build, the check refuses to run unless
   `bin/…/runtimes/linux-arm64/native/libe_sqlite3.so` (VM) / `linux-x64` (CI) has the SHA-256 in §3.1.
5. **No extension loading:** no `EnableExtensions`, `LoadExtension`, `load_extension(` in the .NET tree
   (gate grep). In-memory or tmpfs database files only.
6. Tests only: `Microsoft.Data.Sqlite` is referenced by the test project (or by adapter projects that
   only the test project runs); nothing is published or deployed.

### 6.3 Re-review triggers (both sets)

- any version change of any of the 9 + 6 packages, a new package in either lock file, or pruning
  turning off (a System.* package appearing in a lock file);
- an SDK change (the prune list and pruning default come from SDK 10.0.404 / runtime 10.0.15);
- `dotnet test`, `MSTest.Sdk`, VSTest mode, any MTP extension (TRX, dumps, retry, coverage, OTel,
  hosting), `--server`, dynamic extensions;
- a new GHSA/OSV/MSRC advisory for any package in the closure, or a SQLite CVE not fixed in 3.54.0 that
  affects the enabled features (watch: 3.53.6/3.50.8/3.44.7 of 2026-11-13 have no release notes yet);
- SQLitePCLRaw 2.1.15 or a move to 3.x (new `SQLite` package id, `SQLitePCLRaw.config.e_sqlite3`);
- switching to B-alt (new review of the resolver and the distro library).

## Residual risk

1. **SQLitePCLRaw's native binary has no traceable build.** No author signature, no tag, no public
   source commit for the `cb` build that produced it; only nuget.org's repository signature and our
   hash pin. The SQLite source id matches sqlite.org, which says which SQLite it claims to be, not that
   nothing was added. The sandbox, not the provenance, is the control.
2. **Telemetry code is present and on by default.** If the env vars are lost (a new CI job, a
   refactor) and the hand-written `Main` is not used, CI would send hashed telemetry to
   `dc.services.visualstudio.com`.
3. **More build-time code in MSBuild and the compiler:** two MTP MSBuild tasks and MSTest analyzers,
   Microsoft-signed, in the sandbox.
4. **Microsoft.Data.Sqlite 10.0.15 was tested by Microsoft with 2.1.13, not 2.1.14.** Same major,
   additive generated provider changes in `a89750630f`; a compatibility break would show as a test
   failure, not a security issue.

## Could not verify

- **Nothing was restored or run.** The 9/6 closures after pruning, the resolution of `SQLitePCLRaw.core`
  to 2.1.14, `dotnet exec` of an MTP app, and the absence of any network/pipe at run time are from
  nuspecs, targets and source, not from a real restore or run. The first lock file must be compared
  with §2 before it is committed.
- Authenticode of the DLLs inside the packages (only the package signatures were checked); the
  ApplicationInsights channel's disk behaviour; Ubuntu's assessment of the 2026-10 SQLite CVEs for
  3.45.1; the testfx tag name for `0b1d8b5f` (the nuspec commit was used directly).
- The 2.1.13/2.1.14 native binaries were not rebuilt from SQLite sources.
