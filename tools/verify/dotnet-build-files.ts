// The .NET build-file gate (dotnet-sdk-review.md C8; nuget-mstest-sqlite-review.md 6.1.7 and 6.2.5; decisions
// D30 and D31). The check runs it before any dotnet command, in the worker VM and in CI. It reads text only:
// nothing in apps/dotnet runs. The VM checks the same build files again, on the copy it builds, against its own
// root-owned SHA-256 pins, and scans the built assemblies; this gate tells the worker why, in words, before a
// build starts.
import { existsSync } from 'node:fs'
import path from 'node:path'
import { BUILD_TARGET, loadReviewedBuildTarget } from './repository-build-target.ts'
import { configuredBuild } from './engine/dotnet-build.ts'

export type { BuildFileViolation } from './engine/build-checks.ts'
export { REFLECTION, blankLiterals, checkCSharp, codeView, csTokens, lineAt, type CsToken } from './engine/dotnet-code.ts'

function reviewedChecks(repo: string) {
  try {
    const { library, build } = loadReviewedBuildTarget(repo)
    return configuredBuild(library, build)
  } catch (error) {
    if (!import.meta.main) throw error
    console.log('dotnet build configuration: ' + (error instanceof Error ? error.message : String(error)))
    process.exit(1)
  }
}

const repo = path.resolve(import.meta.dirname, '../..')
export const { PINNED_BUILD_FILES, checkAncestors, checkCSharpPlacement, checkDotnetTree, checkLockFile, checkProject } =
  reviewedChecks(repo)

function runBuildGate(): number {
  const root = BUILD_TARGET.root
  const tree = path.join(repo, root)
  const violations = checkAncestors(repo)
  if (existsSync(tree)) {
    violations.push(...checkDotnetTree(tree).map(violation => ({ ...violation, file: root + '/' + violation.file })))
  } else {
    console.log(`dotnet build files: ${root} does not exist; only the directories above it are checked`)
  }
  for (const violation of violations) console.log(`${violation.file}:${violation.line}: ${violation.message}`)
  console.log(`dotnet build files: ${violations.length} violation(s)`)
  return violations.length > 0 ? 1 : 0
}

if (import.meta.main) process.exitCode = runBuildGate()
