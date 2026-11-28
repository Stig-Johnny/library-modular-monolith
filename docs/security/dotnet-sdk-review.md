---
title: "Security review: the .NET 10 SDK (10.0.404) as the toolchain for the C#/.NET port (P9) in the worker VM and CI"
description: "Scope extension of two earlier internal dotnet reviews (2026-09-24, 2026-11-24) to Stig-Johnny/library-modular-monolith: Microsoft's official linux-arm64 tarball in the isolated worker VM (run as `checker`) and the linux-x64 tarball in GitHub Actions ubuntu-24.04 (read-only, no secrets). APPROVE-WITH-CONDITIONS for SDK 10.0.404 (runtime 10.0.15) from a SHA-512-checked tarball, installed by a plain run step (no actions/setup-dotnet). The SDK alone can build and run tests with ZERO NuGet packages, but only with an in-repo test harness: every test framework (MSTest, xUnit, NUnit) is a NuGet package, and the smallest (MSTest 4.5.3) is a 14-package, Microsoft-only closure that needs its own review. The owner decides."
type:     decision
date:     2026-11-28
status:   accepted (owner, 2026-11-28: "Approve both (Recommended)"); .NET SDK 10.0.404 under the conditions in section 6
recommended: ["dotnet-sdk-10.0.404-linux-arm64.tar.gz (worker VM) and dotnet-sdk-10.0.404-linux-x64.tar.gz (CI), SHA-512 pinned; no NuGet packages; in-repo test harness"]
conditional: ["MSTest 4.5.3 closure (14 packages) only after its own review, if the owner prefers a framework"]
rejected: ["actions/setup-dotnet (unapproved; its install script checks file size, not hash)", "the runner's preinstalled /usr/share/dotnet", "dnx / dotnet tool exec / dotnet tool install|restore", "dotnet workload *", "file-based apps with #:package or #:sdk", "dotnet watch", "dotnet dev-certs"]
reviewer: "claude-opus-5-5 (fresh security reviewer, 2026-11-28, 12:18-12:45 UTC)"
---

# Security review: the .NET 10 SDK for the C#/.NET port (P9)

**Scope.** D14/D23 (`docs/decisions-log.md`) put a C#/.NET port of the pilot slice into P9, built by
the worker and checked by the same gates. That needs the .NET SDK in two places:

1. the **worker VM** (Ubuntu, **linux-arm64**), no internet, repository code run as the separate
   unprivileged `checker` account in a fresh systemd unit with a read-only checkout and a 256 MB
   tmpfs (`docs/worker.md`);
2. **GitHub Actions**, `ubuntu-24.04` **x64**, `permissions: contents: read`, no secrets, SHA-pinned
   actions only (`.github/workflows/ci.yml`).

Never on a developer Mac or the host. Out of scope and not approved: any NuGet package, `dotnet
tool`, `dnx`, workloads, `dotnet watch`, `dev-certs`, ASP.NET Core hosting in CI beyond in-process
tests, publishing, containers.

**Builds on.** Two earlier internal reviews of the .NET 10 SDK on the owner's own machines
(2026-09-24 and 2026-11-24: first-run behaviour, telemetry, workload manifests). Structure follows
`docs/security/typescript-review.md` in this repo. Two findings below correct the earlier reviews
(§7).

**Method.** Read-only. Microsoft's release metadata was fetched from `builds.dotnet.microsoft.com`
and cross-checked against the copy committed in `dotnet/core` on GitHub. Both SDK tarballs were
downloaded into a new empty directory, hashed with `shasum -a 512`, listed with `tar -t` and Python
`tarfile` (modes, owners, link types), and a handful of files were extracted and read statically
(`dnx`, `.version`, `Microsoft.Common.props`, `Microsoft.Common.CurrentVersion.targets`,
`NuGet.targets`, strings in `dotnet.dll` and `MSBuild.dll`). The Authenticode signature of
`sdk/10.0.404/dotnet.dll` (both architectures) was checked with a small hand-written verifier plus
`openssl`, with a negative control. SDK behaviour was read from `dotnet/sdk` at tag `v10.0.404`
(`cf8b42ed5c0b5ad9c517aacea0aed983c10d91f7`) and, for one comparison, `v10.0.401`
(`32593ca81f8aae7b0d41c1a7198529c3365106b8`); test-platform behaviour from `microsoft/testfx` at
`v4.5.3` (`0b1d8b5f7b2186835e2cf26292f3478f7cca087e`). NuGet closures came from nuspecs on
`api.nuget.org` (metadata only, nothing downloaded). **Nothing downloaded was executed**: no
`dotnet`, no `tar` into a system path, no restore.

## Verdicts (recommendations; the owner decides)

| # | Component | Pin | Verdict |
|---|---|---|---|
| 1 | **.NET SDK 10.0.404** (runtime + ASP.NET Core 10.0.15), Microsoft build, linux-arm64 tarball, **worker VM** | `dotnet-sdk-10.0.404-linux-arm64.tar.gz`, 235,410,674 B, SHA-512 `3533a3869da219cac45c567aadac3d8e96cdf1c6a04fe1c1d5fdeefea5d45af8424488f0144730d11b4a751f7ad546fb11e4c2b2725cd8401efee726711f8f11` (SHA-256 `dcc820a4277ab6bb3f648c609d86f2a7912ba9a3d166545e7b95dff419c12f0f`) | **APPROVE-WITH-CONDITIONS** (§6) |
| 2 | same SDK, linux-x64 tarball, **CI** | `dotnet-sdk-10.0.404-linux-x64.tar.gz`, 243,138,887 B, SHA-512 `577d0eb17fec33d029104c5c63a1ab0accc3e28776274abef2218dbac5af18d2109b5406d26b31d76f5c245215e3ba0926a94c20246c672c41847c9e1eb1dc50` (SHA-256 `c0610757a818fde4b960d27a0ac421f273068a05dc5ec7abafc01dbf84e9cb4d`) | **APPROVE-WITH-CONDITIONS** (§6) |
| 3 | Install in CI with a plain `run:` step (curl + `sha512sum --check --strict` + `tar`) | no new action | **Recommended** (§5.2) |
| 4 | `actions/setup-dotnet` (v6.1.0) | not on the approved list | **Not recommended.** Its bundled `externals/install-dotnet.sh` checks only the download's size (`validate_remote_local_file_sizes`, `:594`, `:1059`), never a hash; it also resolves versions at run time and offers NuGet auth and cache features we do not want |
| 5 | Tests with **no NuGet package** (in-repo harness, §4) | n/a | **Recommended** |
| 6 | MSTest 4.5.3 (`MSTest.TestFramework` + `MSTest.TestAdapter`, 14-package closure) | not reviewed here | **Needs its own review** before use (§4.3); the smallest framework option |
| 7 | xUnit v3 4.0.3 (23-package closure, 9 non-Microsoft) | not reviewed here | **Not recommended** (larger, two publishers) |
| 8 | `dnx`, `dotnet tool exec/install/restore`, `dotnet workload *`, `dotnet run file.cs` with `#:package`/`#:sdk`, `dotnet watch`, `dotnet dev-certs`, `dotnet new` (template downloads), MSBuild server | n/a | **NOT APPROVED** |

**Read this first.** Three facts shape the conditions:

- **A project file is a program.** `.csproj`, `Directory.Build.props/.targets`, `*.rsp`, and any
  imported `.props/.targets` can run `Exec`, compile inline C# tasks, load task DLLs and loggers, and
  read every environment variable as a property. No flag makes MSBuild evaluation safe. But a
  worker-written project is no more powerful than worker-written test code, which the check runs
  anyway. **The control is the sandbox that already holds test code** (`checker`, no network, no
  credentials, read-only checkout, killed at the end); the MSBuild-specific conditions below remove
  what the sandbox does not cover: persistence between checks (user-level imports, build servers,
  `~/.dotnet`, `~/.nuget`), silent network use (telemetry, NuGet, workload manifests) and widening of
  the reviewed surface (packages, tools, response files).
- **No test framework ships in the SDK.** The SDK carries VSTest (`vstest.console.dll`,
  `testhost.dll`) but no framework and no adapter, so `dotnet test` finds nothing without at least
  one package. A zero-package suite means an in-repo harness run with `dotnet exec`.
- **`DOTNET_CLI_WORKLOAD_UPDATE_NOTIFY_DISABLE=1` does nothing.** It is parsed with
  `bool.TryParse`, which accepts only `true`/`false` (§3.4). Use lowercase `true` for every boolean
  variable in this review; it is the one spelling every consumer accepts.

## 1. Trust signals

| Signal | Finding |
|---|---|
| Publisher | Microsoft / .NET Foundation. `dotnet/runtime` (2019, 18,473 stars), `dotnet/sdk` (2016, 3,252), `dotnet/dotnet` VMR (2022, 1,335), all MIT, all pushed 2026-11-28. Tarball `LICENSE.txt`: MIT, ".NET Foundation and Contributors" |
| Support | 10.0 is **LTS**, `support-phase: active`, EOL **2028-11-14** (`releases-index.json`). 11.0 (STS, 11.0.100) shipped 2026-11-10 with the same EOL; D21 names .NET 10, and 10 matches an earlier internal review |
| Release | 10.0.15 / SDK 10.0.404, **2026-11-10**, `security: true` (18 days old at review). SDK bands in that release: 10.0.404 and 10.0.115 |
| Build | Built by Microsoft's internal pipeline from the VMR. `sdk/10.0.404/.version` in both tarballs records commit `2ab2854867733112c84ac12c4273d7970ac3afdf`, which is the `dotnet/dotnet` tag `v10.0.404` (VMR release published 2026-11-10T13:50:25Z, `immutable: false`). That commit is unsigned ("Merged PR 67935: [internal/release/10.0.405] …"); `dotnet/sdk`'s `v10.0.404` commit is GitHub-verified |
| Tar entries | Uploaded by `cloudtest_azpcontainer` (uid/gid 2001) — Microsoft's build agent |
| Security process | MSRC; advisories in `dotnet/announcements` and per-repo GHSAs |

## 2. Version and artifacts

### 2.1 Which SDK

**10.0.404** (feature band 4xx, the last band of .NET 10; runtime and ASP.NET Core 10.0.15). It is:

- the `latest-sdk` for channel 10.0 in `releases-index.json`;
- the **patched version** for GHSA-q7j6-px74-p2vw / CVE-2026-114155 (dotnet-watch EoP, Linux and
  macOS, affected 10.0.300–10.0.303 and 10.0.400–10.0.403; the 1xx band is not listed);
- the version an earlier internal review already approved.

10.0.115 (1xx band, same runtime) would also be acceptable; it has no advantage here.

Advisories after 2026-11-10 in `dotnet/announcements` (#519–#526): Aspire (two), Visual Studio
RCE (several), and CVE-2026-118741 in the **scaffolding packages**
`Microsoft.VisualStudio.Web.CodeGenerators.Mvc` / `.CodeGeneration.Design` (patched 10.0.3). None
is a newer SDK or runtime fix than 10.0.404/10.0.15, and none applies to this use.

### 2.2 Artifacts and hashes

| | linux-arm64 (worker VM) | linux-x64 (CI) |
|---|---|---|
| URL | `https://builds.dotnet.microsoft.com/dotnet/Sdk/10.0.404/dotnet-sdk-10.0.404-linux-arm64.tar.gz` | `https://builds.dotnet.microsoft.com/dotnet/Sdk/10.0.404/dotnet-sdk-10.0.404-linux-x64.tar.gz` |
| Size | 235,410,674 B (676.9 MB unpacked) | 243,138,887 B (645.0 MB unpacked) |
| SHA-512 (computed = metadata) | `3533a386…11f8f11` (full value in §Verdicts) | `577d0eb1…1eb1dc50` |
| SHA-256 (computed) | `dcc820a4…c12f0f` | `c0610757…84e9cb4d` |

The SHA-512 values come from three places, and all agree with the computed hashes:

1. `https://builds.dotnet.microsoft.com/dotnet/release-metadata/10.0/releases.json` (`releases[0]`,
   `sdks[0].files[]`, `hash`);
2. the same file committed in GitHub `dotnet/core` at `release-notes/10.0/releases.json` (a second
   channel: GitHub, not the Azure blob);
3. `https://builds.dotnet.microsoft.com/dotnet/checksums/10.0.15-sha.txt`.

**Signatures.** There is **no detached signature** for the binary tarballs (`…tar.gz.sig` returns
404 BlobNotFound). The VMR release has `dotnet-10.0.404.tar.gz.sig` for the **source** tarball only.
So:

- the native ELF files (`dotnet`, `host/fxr/10.0.15/libhostfxr.so`, `libcoreclr.so`, …) are
  **unsigned**; their integrity rests only on the SHA-512 above;
- the managed assemblies are **Authenticode-signed**. For `sdk/10.0.404/dotnet.dll` in both
  tarballs, the computed PE digest (x64 `1985b44b…4936b7`, arm64 `12c1b956…cf782`) equals the digest
  inside `SpcIndirectDataContent`, the `messageDigest` attribute matches, and the RSA signature over
  the signed attributes verifies against the leaf `CN=.NET, O=Microsoft Corporation` (valid
  2026-04-16 to 2027-04-15, SHA-256 fingerprint `35:E6:8C:D8:…:8E:AE`), which chains to `Microsoft
  Code Signing PCA 2024` (fingerprint `3D:AD:FA:F8:…:2F:8F`). Negative control: flipping one bit of
  the embedded digest makes the `messageDigest` check fail.

### 2.3 Contents

Both tarballs: 5,631 entries, only regular files and directories (**no symlinks, hard links,
devices, setuid/setgid, absolute or `..` paths**), modes 755/644/744 only, **nothing group- or
world-writable**. Top level: `dotnet`, `dnx`, `host/`, `shared/` (Microsoft.NETCore.App and
Microsoft.AspNetCore.App 10.0.15), `packs/` (Microsoft.NETCore.App.Ref, Microsoft.AspNetCore.App.Ref
and the apphost pack for the tarball's own RID), `sdk/10.0.404/`, `sdk-manifests/10.0.100/`
(workload manifests: android, ios, maui, emscripten, mono toolchain…; manifests only, no workload is
installed), `templates/`. The bundled targeting and apphost packs are why a plain `net10.0` build
needs no download.

`dnx` (new in .NET 10) is a 732-byte shell script: `exec "$DOTNET" exec "$SDK_PATH" dnx "$@"`. It
**downloads a NuGet tool package and runs it**, like `npx`. It is not approved (§6).

## 3. What `dotnet build` / `dotnet test` do at run time

Paths below are `dotnet/sdk` at `v10.0.404` unless stated.

### 3.1 First run (per user profile)

`src/Cli/dotnet/Program.cs:186-231` and `src/Cli/Microsoft.DotNet.Configurer/DotnetFirstTimeUseConfigurer.cs:42-102`.
On the first command for a given `DOTNET_CLI_HOME` (default `$HOME`), the CLI:

- writes sentinels under `$DOTNET_CLI_HOME/.dotnet/` (`10.0.404.dotnetFirstUseSentinel`,
  `10.0.404.toolpath.sentinel`, the ASP.NET certificate sentinel) and runs NuGet's state migration;
- **generates the ASP.NET Core HTTPS development certificate** unless
  `DOTNET_GENERATE_ASPNET_CERTIFICATE=false` (`Program.cs:191`; on Linux it goes to the user's .NET
  X509 store under `~/.dotnet/corefx/cryptography/x509stores/` — inference from the runtime's store
  layout, not read here);
- **adds `~/.dotnet/tools` to PATH only for the native installer**: on Linux with a tarball,
  `EnvironmentPathFactory.cs:20-58` returns `DoNothingEnvironmentPath`; `LinuxEnvironmentPath`
  (which writes `/etc/profile.d/dotnet-cli-tools-bin-path.sh`) is used only when invoked from the
  native installer. Set `DOTNET_ADD_GLOBAL_TOOLS_TO_PATH=false` anyway;
- runs a **workload integrity check** unless `DOTNET_SKIP_WORKLOAD_INTEGRITY_CHECK` is true; it
  defaults to true only when a CI environment is detected (`Program.cs:195-197`, `:423-433`). In the
  VM no CI variable is set, so set it;
- prints the banner unless `DOTNET_NOLOGO`.

`DOTNET_SKIP_FIRST_TIME_EXPERIENCE` is not read anywhere in this code path.

### 3.2 Telemetry

`src/Cli/dotnet/Telemetry/Telemetry.cs:24` holds an Application Insights connection string
(`southcentralus-0.in.applicationinsights.azure.com`; present in the shipped `dotnet.dll`). Enabled
is `!GetEnvironmentVariableAsBool("DOTNET_CLI_TELEMETRY_OPTOUT", CompileOptions.TelemetryOptOutDefault)`
(`:47`). In Microsoft's builds the default is **on** (documented by Microsoft; the constant is
inlined and was not confirmed in the binary). It uses a `PersistenceChannel` (`:145-151`), i.e. it
spools to disk when offline. Properties include a hashed MAC address / machine id, a hash of the
current directory, kernel and libc versions, Docker and CI detection
(`TelemetryCommonProperties.cs:40-90`). In .NET 10 MSBuild activity also flows through this client.
`DOTNET_CLI_TELEMETRY_OPTOUT=true` turns all of it off.

Microsoft.Testing.Platform (only if a framework is adopted, §4.3) has its own telemetry through
`Microsoft.Testing.Extensions.Telemetry` → `Microsoft.ApplicationInsights`. It is off when
`TESTINGPLATFORM_TELEMETRY_OPTOUT` or `DOTNET_CLI_TELEMETRY_OPTOUT` is **exactly `"1"` or `"true"`**
(testfx `src/Platform/Microsoft.Testing.Platform/Telemetry/TelemetryManager.cs:58-64`); `TRUE` or
`yes` would not count.

### 3.3 NuGet restore

`dotnet build` and `dotnet test` restore first. Facts that matter:

- **A project with no `PackageReference` downloads nothing** for `net10.0`: the reference packs and
  the apphost pack are in `packs/` (§2.3). Packages appear only through `PackageReference`,
  `PackageDownload`, an MSBuild project SDK not in `sdk/10.0.404/Sdks/` (e.g. `MSTest.Sdk`), trimming
  or AOT (`Microsoft.NET.ILLink.Tasks`, ILCompiler), or a `global.json` `msbuild-sdks` entry.
  (Inference from the SDK layout and targets; an offline zero-package build was not run.)
- **NuGetAudit is on by default** (`NuGet.targets:73-74`) and asks the configured sources for
  vulnerability data. Set `-p:NuGetAudit=false` (with zero packages there is nothing to audit; with
  packages, audit is done in the review instead).
- **Config discovery** walks up from the project directory for `NuGet.Config`, then the user config
  (`~/.nuget/NuGet/NuGet.Config`, created with nuget.org on first restore if absent), then machine
  configs. `--configfile <file>` restricts restore to that one file. A project can still add sources
  with `RestoreSources` / `RestoreAdditionalProjectSources`, so those properties are forbidden by the
  build-file gate (§6, C8).
- Restore writes to `NUGET_PACKAGES` (default `~/.nuget/packages`), `NUGET_HTTP_CACHE_PATH`
  (`~/.local/share/NuGet/http-cache`) and loads credential-provider **plugins** from
  `~/.nuget/plugins` / `NUGET_PLUGIN_PATHS` when a source needs authentication. A persistent home
  would let one check plant a plugin or a package for the next; a fresh home per check removes that.

### 3.4 Workload manifests and update checks

`src/Cli/dotnet/Commands/Workload/Install/WorkloadManifestUpdater.cs:110-126`, `:442-450`, `:520`:
`build`, `restore`, `run`, `test`, `pack`, `publish` may fetch **workload advertising manifests**
from the configured NuGet feeds in the background, at most once per
`DOTNET_CLI_WORKLOAD_UPDATE_NOTIFY_INTERVAL_HOURS` (default 24), writing
`$DOTNET_CLI_HOME/.dotnet/sdk-advertising/` and `.workloadAdvertisingManifestSentinel*`.

The switch is `BackgroundUpdatesAreDisabled() => bool.TryParse(Env("DOTNET_CLI_WORKLOAD_UPDATE_NOTIFY_DISABLE"), out var v) && v`
(`:520`; same at `:162`, and identical at `v10.0.401`). `bool.TryParse` accepts only
`true`/`false` (any case). **`=1` leaves background updates on.** Use `=true`. By contrast,
`DOTNET_CLI_TELEMETRY_OPTOUT`, `DOTNET_NOLOGO`, `DOTNET_GENERATE_ASPNET_CERTIFICATE`,
`DOTNET_ADD_GLOBAL_TOOLS_TO_PATH` and `DOTNET_SKIP_WORKLOAD_INTEGRITY_CHECK` go through
`EnvironmentProvider.GetEnvironmentVariableAsBool` (`src/Cli/Microsoft.DotNet.Cli.Utils/EnvironmentProvider.cs:112-133`),
which accepts `true`/`1`/`yes` and `false`/`0`/`no`.

With a `NuGet.Config` that has no sources (or only a local folder), the fetch has nowhere to go;
the variable is still set so that nothing is attempted and nothing is written.

### 3.5 Build servers and their lifetimes

Three kinds of long-lived process can outlive a `dotnet build`:

| Server | Default | Lifetime | Off switch |
|---|---|---|---|
| MSBuild worker nodes (node reuse) | **on** | idle nodes linger (minutes) and are reused by the next build of the same user | `/nodeReuse:false`, `MSBUILDDISABLENODEREUSE=1` (string present in `MSBuild.dll`) |
| Roslyn `VBCSCompiler` (shared compilation) | **on** | stays up after the build (keep-alive) on a per-user pipe | `-p:UseSharedCompilation=false` |
| Razor build server | on for Razor projects | same pattern | `-p:UseRazorBuildServer=false` |
| MSBuild server | **off** unless `DOTNET_CLI_USE_MSBUILD_SERVER=true` (`MSBuildForwardingAppWithoutLogging.cs:14`, `:65-70`) | persistent | leave unset; set `MSBUILDUSESERVER=0` |

`--disable-build-servers` forwards exactly `--property:UseRazorBuildServer=false
--property:UseSharedCompilation=false /nodeReuse:false` (`src/Cli/Microsoft.DotNet.Cli.Definitions/Common/CommonOptions.cs:265-271`).
It is accepted by `build`, `restore`, `clean`, `pack`, `publish`, `run`, `test` and `msbuild`.

In the VM the check unit kills every child at the end, so a server cannot survive a check; the flag
also stops it serving **later steps within the same check**. In CI there is no such kill between
steps: a server started by a repo-controlled build in one step would serve the next `dotnet` step of
the same job. Hence the flag and the env var in both places, and the job order in §5.2.

### 3.6 MSBuild runs project-file code

What a worker-written `.csproj` (or any file MSBuild imports) can do, as the user running the build:

- `<Exec Command="…"/>` — any shell command;
- `<UsingTask … TaskFactory="RoslynCodeTaskFactory">` — inline C# compiled and run in the build;
- `<UsingTask AssemblyFile="…"/>`, `<Analyzer Include="…"/>`, loggers — load any DLL (analyzers
  and source generators run inside the compiler);
- `<Import Project="…"/>` of any path; `$([System.IO.File]::ReadAllText(…))` and other property
  functions; every environment variable is readable as `$(NAME)`;
- `PackageReference` to a package whose `build/*.targets` then runs (needs a feed);
- set `RestoreSources`, `RestoreConfigFile`, `TreatAsLocalProperty` to override CLI properties.

Files MSBuild picks up **without being named**:

- `Directory.Build.props` / `Directory.Build.targets`, the **nearest** one walking up from the
  project directory (`Current/Microsoft.Common.props:19-34`, `Microsoft.Common.targets:45-60`): a
  file in a subdirectory takes precedence over the locked one at the root;
- `Directory.Build.rsp` (MSBuild response file, adds command-line switches such as loggers;
  string present in `MSBuild.dll`; switched off by `-noAutoResponse`);
- **user-location imports** `$(MSBuildUserExtensionsPath)/$(MSBuildToolsVersion)/Imports/Microsoft.Common.props/ImportBefore|ImportAfter/*`
  (`Microsoft.Common.props:84`, `:115`) and `…/Microsoft.Common.targets/ImportBefore|ImportAfter/*`
  (`Microsoft.Common.CurrentVersion.targets:27`, `:7108`), i.e. under the user's home. A check that
  can write its home could plant code that runs in **every later build** of that user. Each is
  guarded by a property (`ImportUserLocationsByWildcard{Before,After}MicrosoftCommon{Props,Targets}`);
- `Directory.Packages.props`, `global.json` (SDK selection, `msbuild-sdks`, test runner),
  `before.<name>.sln.targets` / `after.<name>.sln.targets` for solution builds,
  `runtimeconfig.template.json` (probing paths, startup hooks at `dotnet exec` time),
  `Properties/launchSettings.json` (env vars and commands for `dotnet run`).

**How to constrain it** (the conditions in §6 put these together):

1. The sandbox: checks run as `checker`, offline, without credentials, read-only checkout, killed at
   the end (VM); no secrets, `contents: read`, `persist-credentials: false` (CI). This is the control
   for code execution; nothing below replaces it.
2. A **fresh, check-local home**: `HOME`, `DOTNET_CLI_HOME`, `NUGET_PACKAGES`,
   `NUGET_HTTP_CACHE_PATH`, `TMPDIR` on the per-check tmpfs, so first-run state, user imports, NuGet
   plugins and caches cannot persist into the next check. Plus the four
   `ImportUserLocationsByWildcard…=false` global properties as defence in depth.
3. **Build from a copy**: copy the .NET tree into the tmpfs and build there (the checkout is
   read-only, and `obj/`/`bin/` must go somewhere); the copy's root holds the locked
   `Directory.Build.props`, so no parent directory's file can be imported.
2. **Locked, protected build files**: one root `Directory.Build.props`, `Directory.Build.targets`,
   `global.json`, `NuGet.Config` under the protected paths of ADR 0005, and a new gate that fails on
   any other `Directory.Build.*`, `*.rsp`, `Directory.Packages.props`, `*.sln.targets`,
   `runtimeconfig.template.json`, `launchSettings.json`, `*.props`/`*.targets`, `nuget.config` (any
   case), `.config/dotnet-tools.json`, and on any `.csproj` element outside an allow-list (§6, C8).
   This keeps the reviewed surface small and the network out of reach in CI; it does not make a build
   safe.
5. **Fixed CLI**: global properties on the command line beat project values (unless a project uses
   `TreatAsLocalProperty`, which the gate forbids): `--configfile`, `--disable-build-servers`,
   `-noAutoResponse`, `-p:NuGetAudit=false`, `-p:UseAppHost=false`, the four import switches.
6. **No offline-restore feed at all** for the zero-package path: `NuGet.Config` with `<clear/>` and
   no `<add>`, so any `PackageReference` fails restore even in CI, where the runner has internet.

### 3.7 `dotnet test`

- **VSTest** (default in .NET 10 unless `global.json` selects Microsoft.Testing.Platform):
  `vstest.console` starts `testhost` and talks to it over **TCP on 127.0.0.1**
  (`microsoft/vstest` `src/Microsoft.TestPlatform.CommunicationUtilities/…`, `IPAddress.Loopback`;
  read on the default branch, not at the bundled version). It needs `Microsoft.NET.Test.Sdk` and an
  adapter package. If the check unit denies loopback, it fails.
- **Microsoft.Testing.Platform (MTP)**: the test project is an executable; `dotnet test` drives it
  over named pipes. Needs the MTP packages.
- **In-repo harness** (§4.1): no `dotnet test`, no IPC, no adapter. `dotnet exec <tests.dll>` runs
  it directly and its exit code is the result.

## 4. The test-framework question

**Can build and test run with only the SDK's own packages? Yes — but not with any test framework.**

- The SDK ships `vstest.console.dll` and `testhost.dll`, and no framework or adapter (checked in the
  tarball listing: no MSTest, xUnit, NUnit or `Microsoft.Testing.*` file).
- MSTest, xUnit and NUnit are all NuGet packages. MSTest is Microsoft's (`microsoft/testfx`, MIT),
  so it has the same publisher as the SDK, but it is still code outside the SDK and outside this
  review; under the third-party rule it needs a review, exactly as `typescript` (also Microsoft) did.

### 4.1 Recommended: an in-repo harness, zero packages

The Node port uses `node:test`, which ships with Node (ADR 0002). The closest .NET equivalent is a
small harness in the repo:

- the test project is a console app (`<OutputType>Exe</OutputType>`), referencing the port's
  projects by `ProjectReference`;
- a `[Test]` attribute and an `Assert` class of our own (equality, throws, sequence equality, with
  messages), discovery by reflection over the test assembly, one line per test, non-zero exit on any
  failure, optional name filter. Roughly 150–250 lines, written and reviewed once, under
  `tools/verify/**` or another protected path so the worker cannot weaken it;
- run as `dotnet exec <copy>/artifacts/bin/<Tests>/release/<Tests>.dll` (not `dotnet run`, which
  reads `launchSettings.json`).

What it costs: no IDE test explorer, no TRX, no parallel runner, and the harness must be correct
(a fixture that must fail, as the gates have). What it gives: **zero NuGet packages, no restore
network, no test-platform telemetry, no loopback TCP**, and the same "built-in only" story as the
Node port, which is the point of the portfolio repo. It also keeps the per-check tmpfs (256 MB) well
clear of a package cache.

### 4.2 If a framework is wanted: the minimum set

Closures were walked from nuspecs on `api.nuget.org` (`net10.0` group, else the nearest; lowest
version in each range), **not** from a real restore, so treat the counts as approximate:

| Option | Direct references | Closure | Publishers | Notes |
|---|---|---|---|---|
| **MSTest 4.5.3** on MTP | `MSTest.TestFramework` 4.5.3, `MSTest.TestAdapter` 4.5.3 | **14**: MSTest.TestFramework, MSTest.TestAdapter, MSTest.Analyzers 4.5.3 (analyzer: runs in the compiler); Microsoft.Testing.Platform, .Platform.MSBuild (build targets), .Extensions.Telemetry, .Extensions.TrxReport.Abstractions 2.5.3; Microsoft.TestPlatform.ObjectModel 18.10.2; **Microsoft.ApplicationInsights 2.23.0**; System.Diagnostics.DiagnosticSource 5.0.0, System.Memory 4.5.4, System.Buffers 4.5.1, System.Numerics.Vectors 4.4.0, System.Runtime.CompilerServices.Unsafe 4.5.3 | Microsoft only (testfx `0b1d8b5f`, vstest `3364bfd9`, ApplicationInsights `2faa7e8b`, runtime) | **The smallest option.** With `global.json` `"test": {"runner": "Microsoft.Testing.Platform"}` no `Microsoft.NET.Test.Sdk` is needed. Use `PackageReference`s, **not** `MSTest.Sdk` (an MSBuild project SDK resolved from NuGet). Telemetry off only with `"1"`/`"true"` (§3.2) |
| xUnit v3 4.0.3 | `xunit.v3` | 23, including 9 from the xUnit project (Brad Wilson et al., Apache-2.0: xunit.v3.*, xunit.analyzers 2.3.0) and the same Microsoft.Testing.* 2.5.2 + ApplicationInsights | two | Larger; second publisher |
| VSTest mode (any framework) | adds `Microsoft.NET.Test.Sdk` 18.12.0 | more (TestHost, CodeCoverage) | Microsoft | Needs loopback TCP |

If the owner picks MSTest, it needs **its own review** of all 14 packages (nupkg signatures —
NuGet repository signature verification works on Linux, unlike macOS; `build/` and
`buildTransitive/` targets; analyzers; telemetry paths), then: a committed `packages.lock.json`
restored with `--locked-mode` (SHA-512 content hashes), a `NuGet.Config` with `<clear/>`, one local
folder feed holding exactly the reviewed `.nupkg` files, `<packageSourceMapping>`, and
`signatureValidationMode=require` with nuget.org's repository certificate as trusted signer. In the
VM the folder is copied in and hash-checked like the SDK.

## 5. Installing it

### 5.1 Worker VM (no internet)

1. On the host, download the arm64 tarball, check `sha512sum --check --strict` against the value in
   §Verdicts. Copy it into the VM and check it again in the guest (the TypeScript pattern, D16).
2. As root: `mkdir /opt/library-worker/dotnet && tar -xzf dotnet-sdk-10.0.404-linux-arm64.tar.gz -C /opt/library-worker/dotnet --no-same-owner --no-same-permissions`
   (GNU tar run as root otherwise restores uid/gid **2001** from the archive, which would make the
   SDK writable by whichever VM account has uid 2001), then `chown -R root:root` and `chmod -R go-w`.
3. Record a SHA-256 manifest of every file at install (`find … -type f -exec sha256sum {} +`), and
   have the check runner refuse to start `dotnet` unless at least `dotnet`,
   `host/fxr/10.0.15/libhostfxr.so`, `shared/Microsoft.NETCore.App/10.0.15/libcoreclr.so`,
   `sdk/10.0.404/dotnet.dll` and `sdk/10.0.404/MSBuild.dll` match it (the full manifest is about
   650 MB to hash; once per VM boot is enough for the rest).
4. Mount or keep it read-only for `checker`. Nothing from it runs on the host.
5. Not tested: that CoreCLR's W^X JIT (on by default since .NET 7) works under the check unit's
   hardening. If the unit sets `MemoryDenyWriteExecute=yes` or the kernel has `vm.memfd_noexec=2`,
   the runtime may fail to start; Node's V8 already JITs there, which suggests it is fine. Verify with
   the VM's verifier, and do not "fix" it by loosening the unit without a note.

### 5.2 CI (recommended: no new action)

```yaml
dotnet:
  runs-on: ubuntu-24.04
  timeout-minutes: 15
  permissions:
    contents: read
  env:
    DOTNET_CLI_TELEMETRY_OPTOUT: 'true'
    TESTINGPLATFORM_TELEMETRY_OPTOUT: 'true'
    DOTNET_NOLOGO: 'true'
    DOTNET_GENERATE_ASPNET_CERTIFICATE: 'false'
    DOTNET_ADD_GLOBAL_TOOLS_TO_PATH: 'false'
    DOTNET_SKIP_WORKLOAD_INTEGRITY_CHECK: 'true'
    DOTNET_CLI_WORKLOAD_UPDATE_NOTIFY_DISABLE: 'true'
    MSBUILDDISABLENODEREUSE: '1'
    MSBUILDUSESERVER: '0'
  steps:
    - uses: actions/checkout@de0fac2e4500dabe0009e67214ff5f5447ce83dd # v6
      with:
        persist-credentials: false
    - name: Install the reviewed .NET SDK 10.0.404 (hash-checked tarball, no action)
      run: |
        set -euo pipefail
        curl --fail --silent --show-error --proto '=https' --tlsv1.2 \
          -o "$RUNNER_TEMP/sdk.tgz" \
          https://builds.dotnet.microsoft.com/dotnet/Sdk/10.0.404/dotnet-sdk-10.0.404-linux-x64.tar.gz
        echo "577d0eb17fec33d029104c5c63a1ab0accc3e28776274abef2218dbac5af18d2109b5406d26b31d76f5c245215e3ba0926a94c20246c672c41847c9e1eb1dc50  $RUNNER_TEMP/sdk.tgz" \
          | sha512sum --check --strict
        mkdir "$RUNNER_TEMP/dotnet"
        tar -xzf "$RUNNER_TEMP/sdk.tgz" -C "$RUNNER_TEMP/dotnet" --no-same-owner
        echo "DOTNET_ROOT=$RUNNER_TEMP/dotnet" >> "$GITHUB_ENV"
    - name: Build-file gate (protected files, csproj allow-list)   # our own code, runs before any dotnet
      run: node --disallow-code-generation-from-strings tools/verify/dotnet-build-files.ts
    - name: Build and test the .NET port
      run: |
        set -euo pipefail
        export HOME="$RUNNER_TEMP/home" DOTNET_CLI_HOME="$RUNNER_TEMP/home" \
               NUGET_PACKAGES="$RUNNER_TEMP/nuget" NUGET_HTTP_CACHE_PATH="$RUNNER_TEMP/nuget-http"
        mkdir -p "$HOME"
        "$DOTNET_ROOT/dotnet" build dotnet/tests/Library.Tests.csproj -c Release \
          --configfile dotnet/NuGet.Config --disable-build-servers -noAutoResponse \
          --artifacts-path "$RUNNER_TEMP/artifacts" \
          -p:NuGetAudit=false -p:UseAppHost=false \
          -p:ImportUserLocationsByWildcardBeforeMicrosoftCommonProps=false \
          -p:ImportUserLocationsByWildcardAfterMicrosoftCommonProps=false \
          -p:ImportUserLocationsByWildcardBeforeMicrosoftCommonTargets=false \
          -p:ImportUserLocationsByWildcardAfterMicrosoftCommonTargets=false
        "$DOTNET_ROOT/dotnet" exec "$RUNNER_TEMP/artifacts/bin/Library.Tests/release/Library.Tests.dll"
```

(Paths and project names are illustrative; the shape is the recommendation. `-noAutoResponse` is an
MSBuild switch forwarded by `dotnet build`; confirm on the first run that it is accepted.)

Why this and not `actions/setup-dotnet`:

- it adds **no new action** (setup-dotnet is not on the approved list);
- the approval is the **hash in the workflow**, as for the GitHub release binaries on the approved
  list; setup-dotnet's script (`externals/install-dotnet.sh` at v6.1.0) verifies only the size;
- the `ubuntu-24.04` image already has SDKs under `/usr/share/dotnet` (8.0.x, 9.0.x, 10.0.115,
  10.0.204, 10.0.303, **10.0.404**, 11.0.100 per `actions/runner-images`
  `images/ubuntu/Ubuntu2404-Readme.md:165`), installed by the image build and not reviewed here.
  Calling our muxer by absolute path, with `global.json` set to `10.0.404` and
  `"rollForward": "disable"`, guarantees ours runs; the preinstalled copy is never used;
- about 243 MB per run; no cache action (`actions/cache` is not approved either).

**Job order.** Put the .NET port in its **own job**, and run every gate and hash check before any
repository code in that job. See §7.3 for why this matters for the existing job too.

## 6. Conditions

1. **Exact artifacts.** Only `dotnet-sdk-10.0.404-linux-arm64.tar.gz` (VM) and
   `dotnet-sdk-10.0.404-linux-x64.tar.gz` (CI) from `builds.dotnet.microsoft.com`, each checked with
   `sha512sum --check --strict` against the values in §Verdicts before extraction. A mismatch is a
   new review, never a hash update.
2. **Install.** Into a fresh directory, `--no-same-owner`, root-owned and read-only in the VM
   (§5.1), `$RUNNER_TEMP/dotnet` in CI. No `apt` source, no `dotnet-install.sh`, no
   `actions/setup-dotnet`, never the runner's `/usr/share/dotnet`. Call the muxer by **absolute
   path**. `global.json`: `{"sdk": {"version": "10.0.404", "rollForward": "disable", "allowPrerelease": false}}`.
3. **Environment for every `dotnet` process, from the first one** (lowercase values):
   `DOTNET_CLI_TELEMETRY_OPTOUT=true`, `TESTINGPLATFORM_TELEMETRY_OPTOUT=true`, `DOTNET_NOLOGO=true`,
   `DOTNET_GENERATE_ASPNET_CERTIFICATE=false`, `DOTNET_ADD_GLOBAL_TOOLS_TO_PATH=false`,
   `DOTNET_SKIP_WORKLOAD_INTEGRITY_CHECK=true`, **`DOTNET_CLI_WORKLOAD_UPDATE_NOTIFY_DISABLE=true`**
   (not `1`), `MSBUILDDISABLENODEREUSE=1`, `MSBUILDUSESERVER=0`; `DOTNET_CLI_USE_MSBUILD_SERVER`
   unset. No secret in the environment (MSBuild exposes every variable as a property).
4. **A fresh home per check.** `HOME`, `DOTNET_CLI_HOME`, `NUGET_PACKAGES`, `NUGET_HTTP_CACHE_PATH`
   and `TMPDIR` on the per-check tmpfs (VM) or `$RUNNER_TEMP` (CI), empty at start. Nothing under
   `~/.dotnet`, `~/.nuget` or `~/.local/share/Microsoft/MSBuild` survives a check.
5. **Fixed command line.** `dotnet build <one test .csproj> -c Release --configfile <locked
   NuGet.Config> --disable-build-servers -noAutoResponse --artifacts-path <tmp> -p:NuGetAudit=false
   -p:UseAppHost=false` plus the four `-p:ImportUserLocationsByWildcard…=false`; then `dotnet exec
   <tests.dll>`. Build a project, not a solution. Never `dotnet run` (launch profiles), `dotnet
   test` (until a framework is approved), `dotnet watch`, `dotnet new`, `dotnet tool …`, `dnx`,
   `dotnet workload …`, `dotnet dev-certs`, `dotnet nuget …`, `dotnet publish`, `dotnet pack`, or
   `dotnet <file>.cs` / `dotnet run <file>.cs` (file-based apps; `#:package`/`#:sdk` directives
   download from NuGet).
6. **Build from a copy.** In the VM, copy the .NET tree from the read-only checkout into the check's
   tmpfs and build there; outputs go to `--artifacts-path` on the tmpfs. Keep it under 256 MB (it
   will be, with zero packages).
7. **No packages.** `NuGet.Config`: `<clear/>` and no sources. The port and its tests have no
   `PackageReference`, `PackageDownload`, `PackageVersion`, `Reference`/`HintPath`, `Analyzer`, or
   project SDK other than `Microsoft.NET.Sdk` (and `Microsoft.NET.Sdk.Web` if the HTTP slice needs it;
   both ship in `sdk/10.0.404/Sdks/`). A framework or any other package is a new review (§4.2).
8. **A build-file gate** (our own code in `tools/verify/`, with fixtures that must fail), run before
   any `dotnet` command in CI and in the VM's check:
   - `Directory.Build.props`, `Directory.Build.targets`, `global.json` and `NuGet.Config` exist only
     at the .NET root and match the protected copies; they are protected paths under ADR 0005;
   - no other `Directory.Build.*`, `Directory.Packages.props`, `*.rsp`, `*.props`, `*.targets`,
     `*.sln`/`*.slnx`/`*.sln.targets`, `nuget.config` in any case, `.config/dotnet-tools.json`,
     `runtimeconfig.template.json`, `launchSettings.json`, `*.dll`, `*.nupkg`;
   - every `.csproj` is `<Project Sdk="Microsoft.NET.Sdk">` with only `PropertyGroup`s from an
     allow-list (for example `TargetFramework`=`net10.0`, `OutputType`, `RootNamespace`,
     `AssemblyName`, `Nullable`, `ImplicitUsings`, `LangVersion`, `TreatWarningsAsErrors`,
     `IsPackable`) and `ItemGroup`s with only `ProjectReference` to paths inside the .NET tree. No
     `Import`, `UsingTask`, `Target`, `Exec`, `Choose`, property functions (`$([`), `TreatAsLocalProperty`,
     `Restore*` properties, `Analyzer`, `None`/`Content` with copy metadata.
9. **The sandbox stays the control.** VM: checks as `checker` in the existing unit (no network, no
   credentials, read-only checkout, killed with all children at the end). CI: no secrets,
   `contents: read`, `persist-credentials: false`, its own job, gates before repository code.
10. **Never at runtime, never on a developer machine or the host.** This repo's CI and its worker VM
    only. The earlier internal approvals keep their own scope.
11. **Re-review** on any SDK or runtime version change (patch releases included: 10.0.405 / 10.0.16
    is a new pin), any package, `dotnet test`, a framework, a new `dotnet` sub-command, network or a
    secret in the job, or a new MSRC advisory against the SDK or runtime that is not fixed in 10.0.404.

## Residual risk

1. **Native code has no signature.** The ELF host and runtime are trusted on the SHA-512 alone,
   published by Microsoft on the same CDN as the files, cross-checked against GitHub `dotnet/core`.
   A compromise of Microsoft's release pipeline or of both channels would not be caught.
2. **The build runs ~650 MB of Microsoft code plus worker-written MSBuild and C#.** In both places
   that means no secrets, a read-only checkout and, in the VM, no network. In CI the runner has
   internet: a malicious patch can download and run anything during its own job, as test code can
   already. The gate and the human review of every patch are what keep that out of `main`.
3. **False green in CI.** Repository code that runs in a job can tamper with later steps of that job.
   Splitting jobs and ordering gates first reduces this; the framed result in the VM is stronger.
4. **No source rebuild.** The binaries were not reproduced from the VMR tag.

## Could not verify

- **Nothing was run.** That a zero-package `net10.0` build restores offline without any request, the
  exact first-run files on Linux (dev-cert store path), that `-noAutoResponse` is accepted through
  `dotnet build`, and that CoreCLR's JIT starts under the check unit are inferred from source and
  layout.
- `CompileOptions.TelemetryOptOutDefault` is inlined in `dotnet.dll`; "telemetry on by default in
  Microsoft builds" rests on Microsoft's documentation, not on the binary.
- Authenticode was checked for `sdk/10.0.404/dotnet.dll` only (both arches), up to the `Microsoft
  Code Signing PCA 2024` intermediate; the intermediate's chain to `Microsoft Root Certificate
  Authority 2011`, the timestamp countersignature and the other ~2,000 managed assemblies were not
  checked.
- VSTest's loopback TCP was read on `microsoft/vstest`'s default branch, not at the bundled version.
- NuGet closures in §4.2 are from nuspecs, not a restore; version unification could change them.
- Whether Ubuntu's own `dotnet-sdk-10.0` package (apt, GPG-signed archive) exists for noble was not
  checked; it would be a different (source-built) artifact and a different review.

## 7. Adjacent findings (outside this file, not changed)

(Two findings about the owner's own machines are kept in the internal copy.)

1. **This repo's `ci.yml` runs repository code before the gates in one job.** `Tests` (`node
   --test`, repository code) runs before `Gates G1-G4, G6 and G8` and `Types`, and after the
   TypeScript hash check, with a writable checkout. A malicious test could rewrite
   `tools/verify/*.ts` or `node_modules/typescript/lib/_tsc.js` on disk and make the later steps pass.
   Run the gates and `tsc` before the tests, or in a separate job. The .NET job in §5.2 follows that
   order.
4. **SQLite for the .NET pilot.** The Node slice uses `node:sqlite`. In .NET the usual path,
   `Microsoft.Data.Sqlite`, pulls `SQLitePCLRaw.*` (third-party, Eric Sink) with a bundled native
   `e_sqlite3`. A zero-package alternative is a small P/Invoke layer over the distro's
   `libsqlite3.so.0` (the ubuntu-24.04 image lists sqlite3 3.45.1; the VM's package was not checked).
   This needs a decision before P9; either way it is outside this review.
5. **The C# extractor** (P9) needs a C# parser. Roslyn ships inside the SDK
   (`sdk/10.0.404/Roslyn/bincore/Microsoft.CodeAnalysis.CSharp.dll`), so referencing those reviewed
   bytes avoids a package, at the cost of depending on the SDK's private layout; the
   `Microsoft.CodeAnalysis.CSharp` NuGet package would be a new review.

## Sources

- Release metadata: `https://builds.dotnet.microsoft.com/dotnet/release-metadata/releases-index.json`,
  `…/10.0/releases.json`, `https://builds.dotnet.microsoft.com/dotnet/checksums/10.0.15-sha.txt`;
  GitHub `dotnet/core` `release-notes/10.0/releases.json`.
- Tarballs: the two URLs in §2.2 (downloaded, hashed, listed, partly extracted); HEAD of
  `…linux-x64.tar.gz.sig` (404).
- Source: `dotnet/sdk` at `v10.0.404` (`cf8b42ed`): `src/Cli/dotnet/Program.cs`,
  `src/Cli/Microsoft.DotNet.Configurer/DotnetFirstTimeUseConfigurer.cs`,
  `src/Cli/dotnet/ShellShim/{EnvironmentPathFactory,LinuxEnvironmentPath}.cs`,
  `src/Cli/dotnet/Telemetry/{Telemetry,TelemetryCommonProperties}.cs`,
  `src/Cli/dotnet/Commands/Workload/Install/WorkloadManifestUpdater.cs`,
  `src/Cli/Microsoft.DotNet.Cli.Definitions/Common/CommonOptions.cs`,
  `src/Cli/Microsoft.DotNet.Cli.Utils/{EnvironmentProvider,MSBuildForwardingAppWithoutLogging}.cs`,
  `src/Cli/dotnet/BuildServer/{MSBuildServer,VBCSCompilerServer}.cs`, `src/Common/EnvironmentVariableNames.cs`;
  `WorkloadManifestUpdater.cs` at `v10.0.401` (`32593ca8`). `dotnet/dotnet` tag `v10.0.404`
  (`2ab28548`) and its release. Shipped targets: `sdk/10.0.404/Current/Microsoft.Common.props`,
  `Microsoft.Common.targets`, `Microsoft.Common.CurrentVersion.targets`, `NuGet.targets`.
- Test platform: `microsoft/testfx` at `v4.5.3` (`0b1d8b5f`):
  `src/Platform/Microsoft.Testing.Platform/Helpers/EnvironmentVariableConstants.cs`,
  `…/Telemetry/TelemetryManager.cs`; `microsoft/vstest` code search (`IPAddress.Loopback`).
- NuGet: `api.nuget.org/v3-flatcontainer/<id>/index.json` and `<id>.nuspec` for MSTest.TestFramework,
  MSTest.TestAdapter, MSTest.Sdk, xunit.v3, Microsoft.Testing.Platform, Microsoft.NET.Test.Sdk and
  their dependencies.
- Advisories: `dotnet/announcements` issues #519–#526; GHSAs of `dotnet/runtime`, `dotnet/sdk`,
  `dotnet/aspnetcore` (latest three each); GHSA-q7j6-px74-p2vw.
- CI: `actions/setup-dotnet` v6.1.0 (`action.yml`, `externals/install-dotnet.sh`);
  `actions/runner-images` `images/ubuntu/Ubuntu2404-Readme.md`.
- This repo: `docs/worker.md`, `docs/adr/0002-zero-third-party-dependencies.md`,
  `docs/decisions-log.md` (D14, D15, D18, D21, D23), `docs/00-plan.md` (P9), `.github/workflows/ci.yml`,
  `docs/security/typescript-review.md`; the earlier internal dotnet reviews.

## TL;DR

- **APPROVE-WITH-CONDITIONS: .NET SDK 10.0.404 (runtime 10.0.15)**, from Microsoft's SHA-512-pinned
  linux-arm64 (VM) and linux-x64 (CI) tarballs, installed by a plain hash-checked `run:` step rather
  than `actions/setup-dotnet`, under the 11 conditions in §6.
- **Test framework:** the SDK has none. Every framework is a NuGet package. The recommendation is a
  small harness in the repo run with `dotnet exec`, so the port needs **zero packages**. If the owner
  wants a framework, the minimum is MSTest 4.5.3 (14 Microsoft packages), and it needs its own review.
- **Corrections to earlier reviews:** `DOTNET_CLI_WORKLOAD_UPDATE_NOTIFY_DISABLE=1` does nothing; the
  value must be `true`. And this repo's CI runs tests before the gates in the same job.
