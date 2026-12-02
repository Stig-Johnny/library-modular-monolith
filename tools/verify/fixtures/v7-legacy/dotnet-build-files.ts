// The .NET build-file gate (dotnet-sdk-review.md C8; nuget-mstest-sqlite-review.md 6.1.7 and 6.2.5; decisions
// D30 and D31). The check runs it before any dotnet command, in the worker VM and in CI. It reads text only:
// nothing in apps/dotnet runs. The VM checks the same build files again, on the copy it builds, against its own
// root-owned SHA-256 pins, and scans the built assemblies; this gate tells the worker why, in words, before a
// build starts.
import { existsSync } from 'node:fs'
import path from 'node:path'
import { BUILD_TARGET, checkReviewedBuildTarget } from '../../repository-build-target.ts'
import { buildReaders } from '../../engine/build-checks.ts'
export type { BuildFileViolation } from '../../engine/build-checks.ts'
export { REFLECTION, blankLiterals, checkCSharp, codeView, csTokens, lineAt, type CsToken } from '../../engine/dotnet-code.ts'

/**
 * The protected build files of apps/dotnet (ADR 0005) and their SHA-256. Only the lead changes a build file,
 * and changes this table and the VM's pins with it.
 */
export const PINNED_BUILD_FILES: Readonly<Record<string, string>> = {
  '.editorconfig': 'ee5aaee531e04c8491bcca276ed39f2db6eca3e268557eec25610f831a03abc6',
  '.gitignore': '9803669bc56e5a54f73283f83918ffd6303770f5d3705b6d6323ae64a525a75c',
  'Directory.Build.props': '49b4ab3428cc5e4b5994a87b90f445a01c7040618f9fb389c9cedc205548a7a2',
  'Directory.Build.targets': '8208e7faffddf8c5b8f9003c8e2b09fd426e4e3aed06f10ddf7f26c4cd418670',
  'global.json': '1611fd8a78391a91ae11893b73f5eb4ab1ba64787a6d492d025a2ca5767de380',
  'NuGet.Config': '3542105b47cbe4788fca8d28d15641e84e2ba209f8c9624313ac038e96369a51',
  'src/Library.Catalogue/Library.Catalogue.csproj': '4ac76b64af27af0ef3f887a161c39067f8c036bf3bd8ca78a2686a00524d533b',
  'src/Library.Catalogue/packages.lock.json': 'c5abb15efae8c8d507f9f24e0d2ee0639340c337922244c785fa578a4ff88c74',
  'src/Library.Commons/Library.Commons.csproj': '82c4881825ad2a383530c5a7cc6a1873d2ec03ebd88adc52e656028a5d2fa744',
  'src/Library.Commons/packages.lock.json': '228997362029bdc560dc4b8f4ae1da72f838de2e535c2cda750492ac94e8df82',
  'src/Library.Lending/Library.Lending.csproj': '58c3e7b9123e378789bab22d52e19962eacdb1572f826b4c069116b871eb6b8c',
  'src/Library.Lending/packages.lock.json': '0b76e3eab49b1aa47a3acbb8e5b283c3262aa97c7af76d2205ea1d4383ce2ece',
  'src/Library/Library.csproj': '7c89181714851e3720e79f02b33d224cf096dd995415478d74ecdca17d532197',
  'src/Library/packages.lock.json': 'f1394bd6df520799691feef7424604f5b128f17af6065ba765a4ac6c3c3bc92f',
  'tests/Library.Tests/Library.Tests.csproj': '9df1e51ea54ebf1f9f317ec4a96fbb74590dbf338bbf583cead9a34ee34dce4c',
  'tests/Library.Tests/packages.lock.json': 'b3557dd919d07c2611569626b52eb8a0c9e0c0e3365b4dfae03d1c4a62f5289d',
  'tests/Library.Tests/Program.cs': '5d08dba5ef0cf45c090b277731d94706c96a0ce84317a793696ea807e2e66fd3',
}

/** The packages the reviews approved, as `id@version` (nuget-mstest-sqlite-review.md 6.1.1 and 6.2.1). */
const REVIEWED_PACKAGES = new Set([
  'MSTest.TestFramework@4.5.3',
  'MSTest.TestAdapter@4.5.3',
  'Microsoft.Data.Sqlite@10.0.15',
  'SQLitePCLRaw.bundle_e_sqlite3@2.1.14',
])

/**
 * The 15 reviewed packages (9 for MSTest, 6 for Microsoft.Data.Sqlite) as `id@version` and their lock-file
 * contentHash: NuGet's SHA-512 (base64) of the package without its `.signature.p7s` entry, which is not the
 * registry's whole-file SHA-512 in nuget-mstest-sqlite-review.md section 2. The lead computed these from the
 * 15 hash-checked feed files with a script of their own and they equal what NuGet wrote in the worker VM
 * (#50, review F2). Every package a lock file lists must be one of these, with this hash (6.1.2, 6.2.2).
 */
const REVIEWED_CONTENT: ReadonlyMap<string, string> = new Map(([
  ['Microsoft.ApplicationInsights', '2.23.0', 'nWArUZTdU7iqZLycLKWe0TDms48KKGE6pONH2terYNa8REXiqixrMOkf1sk5DHGMaUTqONU2YkS4SAXBhLStgw=='],
  ['Microsoft.Data.Sqlite', '10.0.15', 'PtnNCUloQOLAXhB09id+0CL2c9yd+9/wi0QHCHPa+zrTKEJTdu07jlUgblFjorYhKnwcHN1VS0z75jN8vFruuQ=='],
  ['Microsoft.Data.Sqlite.Core', '10.0.15', 'mjDz/zleAF78J1KRN9FludN2bzbsMWoXYSLVcawADle7RBhZYpFZYivGRvbvlH/RtXT/gjO0yhG99tzdFiET+A=='],
  ['Microsoft.Testing.Extensions.Telemetry', '2.5.3', '5BGGnfS4MRiftGjOhq7WAJqwf6NIpR8WbHidSFzxoJLMzLwERLDPsWO56VNeuKdhmwPrSSNrlNIXiRj40AeXTQ=='],
  ['Microsoft.Testing.Extensions.TrxReport.Abstractions', '2.5.3', 'Z/7g5CX3v4lk60s+QT52PS8SRiu9zNJ7KkICSAOea6UqIzDeGg6blXZO35LF1HKLwa8nITNKKRwHjEFBDBUD4g=='],
  ['Microsoft.Testing.Platform', '2.5.3', 'JG78yapjF3r3GUj5UWv3m6r4L5hhdusumlhSoO+bkUakMW4kAInn4q3ulnNy1tqNLiwfumFoukdd+NVGbC3A7g=='],
  ['Microsoft.Testing.Platform.MSBuild', '2.5.3', 'HmA8NReM+qPtk+CaYVT1WF24r0r0Xs1AXYItMZnjHysmv/5wtWvDamrIE8DCr/gCr4ZjptsmuV0ELoWHwY4l9w=='],
  ['Microsoft.TestPlatform.ObjectModel', '18.10.2', 'UkVMcQm9l0HT+bZ41v8gtqD6U5QedrDLT4JdNLMTIOo3tR8a6YR9lJ6U6nGz1CYIhS4FHrz/dRL2Vpy7tXjmIA=='],
  ['MSTest.Analyzers', '4.5.3', '2d9suQBg9VeZ9pAStOXLz6l7Co9olPnrb6PpMBadiOZ6ggQpDkKxYXV1Z86Z/7xRij/3/QnzmBEUJ5YgtR6WeQ=='],
  ['MSTest.TestAdapter', '4.5.3', 'FQuJKWlMwcrrVObQ0GcD1A0w9QRRiSlYZ1xLo9Rlt4IO2150A9aoQp1XepTsOgpMYB+UUeMgQsl+GCafzbZbEw=='],
  ['MSTest.TestFramework', '4.5.3', 'i3Ghn0z+fjW65MJ+7De1j38SxdqiN17IEFZFsLOsxoMsf/TLgMoU1v9WiXJHc0Erwd3Vf/dON6a2ArAEs4P1xQ=='],
  ['SQLitePCLRaw.bundle_e_sqlite3', '2.1.14', 'Y6K7m+7ODFmGwAC/ApJY3c68Rq4WPgoIj4GOceagaTow5tLzaJwD9invSWzU8bSMTcKOR101a1ZaU0LQ5SoX/Q=='],
  ['SQLitePCLRaw.core', '2.1.14', 'LqyPmc38sTnZGivatrJ918DhnohR4SUg+I+9ps+nYrh3VC1sRakjpbJfiRLHRstRT7O9l+BOP/zser8vw+qPPw=='],
  ['SQLitePCLRaw.lib.e_sqlite3', '2.1.14', 'h32f78UhMGzr3l2kO8t1+qp7ItqfbmyAFTLjBHqL13/kNeKOR6K6FhOQe/gOzlHnUSFAYNUt3JoVPAEjFRIB9g=='],
  ['SQLitePCLRaw.provider.e_sqlite3', '2.1.14', '53lrHTKoz5jCmwUjiiYD/mZUr34XCAk+Cd2T5fBrCGs7zI956cBSouWoX5owO67QA45YlzsWKSUJE/Ajc5h1bQ=='],
] as const).map(([id, version, hash]): [string, string] => [`${id}@${version}`, hash]))
// The transaction's own check names the two task types it refuses.
const DEFERRED_WORK_CHECK = 'src/Library.Commons/StatementStores.cs'
const SQL_TEXT = new Set(['SqlText', 'AppendLiteral', 'AppendFormatted'])
// Security review S4: exemptions name files, not the Commons directory.
const SQL_TEXT_FILES = new Set(['src/Library.Commons/SqlText.cs', 'src/Library.Commons/OwnerSql.cs'])
const DRIVER_FILE = 'src/Library.Commons/SqliteDatabase.cs'
// Security review S3: a module's factory is exactly src/Library.<Module>/<Module>Database.cs.
const FACTORY = /^src\/Library\.([A-Za-z]+)\/\1Database\.cs$/

// Original binding predicates remain independently callable for the migration comparisons.
const original = buildReaders({
  placement: {
    root: 'apps/dotnet',
    source: 'src',
    factory: file => FACTORY.test(file) && !file.startsWith('src/Library.Commons/'),
    internals: file => /^src\/Library\.(?!Commons\/)[A-Za-z]+\/TestAccess\.cs$/.test(file),
    testAssembly: 'Library.Tests',
    deferred: (file, value) => file === DEFERRED_WORK_CHECK && (value === 'Task' || value === 'ValueTask'),
    sqlText: SQL_TEXT,
    sqlFiles: SQL_TEXT_FILES,
    driverFile: DRIVER_FILE,
    driverType: 'SqliteDatabase',
    methods: new Set(['Exec', 'Prepare', 'Open']),
    open: 'Open',
    advice: {
      sql: 'SqlText belongs to SqlText.cs and OwnerSql.cs; write SQL as capability.Sql($"...") (P9-2 reviews D3, S4)',
      driver: 'the SQLite driver belongs to Library.Commons/SqliteDatabase.cs; a module reaches its database through SqliteDatabase in its factory (P9-2 reviews D5, S4)',
      factory: "only a module's database factory (src/Library.<Module>/<Module>Database.cs) opens its database, runs its schema and prepares statements, as G4 limits db.exec and db.prepare to database.ts (P9-2 reviews D5, S3)",
      internals: 'InternalsVisibleTo: only src/Library.<Module>/TestAccess.cs may grant internals, and only as [assembly: InternalsVisibleTo("Library.Tests")], never in Library.Commons (D38)',
    },
  },
  pins: PINNED_BUILD_FILES, framework: 'net10.0', packages: REVIEWED_PACKAGES, content: REVIEWED_CONTENT,
  ancestors: ['', 'apps'], verifier: 'tools/verify',
  dotfileAdvice: 'the only dotfiles in apps/dotnet are the pinned .editorconfig and .gitignore (D31)',
})

export const { checkAncestors, checkCSharpPlacement, checkDotnetTree, checkLockFile, checkProject } = original

function runBuildGate(repo: string): number {
  try { checkReviewedBuildTarget(repo) }
  catch (error) {
    console.log('dotnet build configuration: ' + (error instanceof Error ? error.message : String(error)))
    return 1
  }
  const tree = path.join(repo, BUILD_TARGET.root)
  const violations = checkAncestors(repo)
  if (existsSync(tree)) {
    violations.push(...checkDotnetTree(tree, PINNED_BUILD_FILES).map((violation) => ({ ...violation, file: `apps/dotnet/${violation.file}` })))
  } else {
    console.log('dotnet build files: apps/dotnet does not exist; only the directories above it are checked')
  }
  for (const violation of violations) console.log(`${violation.file}:${violation.line}: ${violation.message}`)
  console.log(`dotnet build files: ${violations.length} violation(s)`)
  return violations.length > 0 ? 1 : 0
}

if (import.meta.main) process.exitCode = runBuildGate(path.resolve(import.meta.dirname, '../../../..'))
