import { existsSync } from 'node:fs'
import path from 'node:path'

import { loadContracts } from './contracts.ts'
import { dotnetSummaryLines, extractDotnet } from './dotnet-extract.ts'
import { checkDotnetTests } from './dotnet-tests.ts'
import { extractActual, summaryLines } from './extract.ts'
import { checkModules } from './g1-modules.ts'
import { checkLayers } from './g2-layers.ts'
import { checkEvents } from './g3-events.ts'
import { checkData } from './g4-data.ts'
import { checkClones, loadCloneExceptions, type CloneException } from './g6-clones.ts'
import { checkStandards } from './g8-standards.ts'
import { checkParity } from './test-parity.ts'

/** The design-vs-code lines, or nothing when the source cannot be extracted (the gates report it). */
function designLines(srcDir: string, contractsDir: string): string[] {
  try {
    return summaryLines(extractActual(srcDir, contractsDir))
  } catch {
    return []
  }
}

/** G6 and G8 run on the real repository, not on the G1-G4 fixture projects. */
export type StandardsOptions = {
  /** The repository root: G6 and G8 report paths relative to it. */
  repo: string
  /** Directories G6 scans. */
  cloneRoots: string[]
  cloneExceptions: CloneException[]
  /** YYYY-MM-DD, for exception expiry. */
  today: string
}

/** The G6 and G8 settings for the real repository: src/ and tools/verify, with the exceptions file. */
export function repositoryStandards(repo: string, today: string): StandardsOptions {
  return {
    repo,
    cloneRoots: [path.join(repo, 'apps/node/src'), path.join(repo, 'tools/verify')],
    cloneExceptions: loadCloneExceptions(path.join(repo, 'tools/verify/duplicates-baseline.json')),
    today,
  }
}

/** Run every gate that exists and format one report line per result. */
export function runAll(
  srcDir: string,
  contractsDir: string,
  standards: StandardsOptions | null = null,
): { lines: string[]; exitCode: number } {
  let contractCount: number
  try {
    contractCount = loadContracts(contractsDir).length
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return { lines: [`contracts: ${message}`], exitCode: 1 }
  }

  const lines = [`contracts: ${contractCount} parsed`]

  if (!existsSync(srcDir)) {
    lines.push('G1, G2, G3, G4: src/ does not exist yet; nothing to check')
    lines.push(...designLines(srcDir, contractsDir))
    return { lines, exitCode: 0 }
  }

  const g1 = checkModules(srcDir, contractsDir)
  const g2 = checkLayers(srcDir, contractsDir)
  const g3 = checkEvents(srcDir, contractsDir)
  const g4 = checkData(srcDir, contractsDir)
  const g6 = standards === null
    ? []
    : checkClones(standards.cloneRoots, standards.repo, standards.cloneExceptions, standards.today)
  const g8 = standards === null
    ? []
    : checkStandards(srcDir, path.join(path.dirname(srcDir), 'test'), standards.repo)

  for (const violation of [...g1, ...g2, ...g3, ...g4]) {
    lines.push(
      `${violation.gate} src/${violation.file}:${violation.line}: ${violation.message}`,
    )
  }
  for (const [gate, violations] of [['G6', g6], ['G8', g8]] as const) {
    for (const violation of violations) {
      lines.push(`${gate} ${violation.file}:${violation.line}: ${violation.message}`)
    }
  }

  const summary = `G1: ${g1.length} violation(s); G2: ${g2.length} violation(s); G3: ${g3.length} violation(s); G4: ${g4.length} violation(s)`
  lines.push(
    standards === null
      ? summary
      : `${summary}; G6: ${g6.length} violation(s); G8: ${g8.length} violation(s)`,
  )
  lines.push(...designLines(srcDir, contractsDir))
  const failures = g1.length + g2.length + g3.length + g4.length + g6.length + g8.length
  return { lines, exitCode: failures > 0 ? 1 : 0 }
}

if (import.meta.main) {
  const repo = path.resolve(import.meta.dirname, '../..')
  const contractsDir = path.join(repo, 'docs/architecture')
  const result = runAll(
    path.join(repo, 'apps/node/src'),
    contractsDir,
    repositoryStandards(repo, new Date().toISOString().slice(0, 10)),
  )
  for (const line of result.lines) {
    console.log(line)
  }
  let exitCode = result.exitCode

  // P9-6: the C# app against the same contracts (D39), and a C# test for every Node test. D50: the C# tests
  // only read files (G8 rule 5's twin).
  const dotnetSrc = path.join(repo, 'apps/dotnet/src')
  if (existsSync(dotnetSrc)) {
    const dotnet = extractDotnet(dotnetSrc, contractsDir)
    const dotnetTests = checkDotnetTests(path.join(repo, 'apps/dotnet/tests'))
    const parity = checkParity(repo)
    for (const violation of dotnet.violations) {
      console.log(`DOTNET apps/dotnet/src/${violation.file}:${violation.line}: ${violation.message}`)
    }
    for (const violation of dotnetTests) {
      console.log(`DOTNET apps/dotnet/tests/${violation.file}:${violation.line}: ${violation.message}`)
    }
    for (const violation of parity.violations) {
      console.log(`PARITY ${violation}`)
    }
    console.log(`PARITY skipped ${parity.skipped} Node tests with computed names`)
    for (const line of dotnetSummaryLines(dotnet)) {
      console.log(line)
    }
    const dotnetCount = dotnet.violations.length + dotnetTests.length
    console.log(`DOTNET: ${dotnetCount} violation(s); PARITY: ${parity.violations.length} violation(s)`)
    if (dotnetCount + parity.violations.length > 0) exitCode = 1
  }
  process.exitCode = exitCode
}
