import { existsSync } from 'node:fs'
import path from 'node:path'

import { loadContracts, type Contract } from '../../contracts.ts'
import { dotnetSummaryLines, extractDotnet } from './dotnet-extract.ts'
import { checkDotnetTests } from './dotnet-tests.ts'
import { extractActual, summaryLines } from './extract.ts'
import { checkModules } from './g1-modules.ts'
import { checkLayers } from './g2-layers.ts'
import { checkEvents } from './g3-events.ts'
import { checkData } from './g4-data.ts'
import { checkClones, loadCloneExceptions, type CloneException } from './g6-clones.ts'
import { checkStandards } from './g8-standards.ts'
import { kindOf } from './rules.ts'
import { checkParity } from './test-parity.ts'

/**
 * D52's switch: `worker` leaves out the violations of the worker rules (tools/verify/rules.ts), null
 * leaves out nothing. The design rules always run, so the switch has no other value.
 */
export type Without = 'worker' | null

const USAGE = 'usage: node tools/verify/all.ts [--without worker]'

/** The command line: nothing, or `--without worker`; anything else throws the usage. */
export function parseWithout(args: string[]): Without {
  return readWithout(args, USAGE)
}

export function readWithout(args: string[], usage: string): Without {
  if (args.length === 0) return null
  if (args.length === 2 && args[0] === '--without' && args[1] === 'worker') return 'worker'
  throw new Error(usage)
}

/** Keeps the violations the switch does not leave out and counts the ones it drops. */
function ruleSwitch(without: Without, classify: typeof kindOf): { keep<T extends { rule: string }>(violations: T[]): T[]; dropped(): number } {
  let dropped = 0
  return {
    keep<T extends { rule: string }>(violations: T[]): T[] {
      if (without === null) return violations
      const kept = violations.filter((violation) => classify(violation.rule) !== without)
      dropped += violations.length - kept.length
      return kept
    },
    dropped: () => dropped,
  }
}

/** The one line the switch prints: how many violations it left out. */
export function droppedLine(without: 'worker', dropped: number): string {
  return `--without ${without}: dropped ${dropped} violation(s) of ${without} rules`
}

type NodeGates = {
  checkClones: typeof checkClones
  checkStandards: typeof checkStandards
  classify: typeof kindOf
  validateContracts?(contracts: Contract[]): void
  checkModules: typeof checkModules
  checkLayers: typeof checkLayers
  checkEvents: typeof checkEvents
  checkData: typeof checkData
  modelLines(src: string, contracts: string): string[]
}

/** The design-vs-code lines, or nothing when the source cannot be extracted (the gates report it). */
function designLines(gates: NodeGates, srcDir: string, contractsDir: string): string[] {
  try {
    return gates.modelLines(srcDir, contractsDir)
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

/** The result of a run: its report lines, its exit code, and how many violations the switch dropped. */
export type RunResult = { lines: string[]; exitCode: number; dropped: number }

/** Run every gate that exists and format one report line per result; `without` is D52's switch. */
export function runAll(
  srcDir: string,
  contractsDir: string,
  standards: StandardsOptions | null = null,
  without: Without = null,
): RunResult {
  return nodeReport(
    { checkModules, checkLayers, checkEvents, checkData, checkClones, checkStandards, classify: kindOf,
      modelLines: (src, contracts) => summaryLines(extractActual(src, contracts)) },
    'src', path.join(path.dirname(srcDir), 'test'), srcDir, contractsDir, standards, without,
  )
}

/** Format the results supplied by one set of Node readers. G6 and G8 retain their existing scope. */
export function nodeReport(
  gates: NodeGates, displayRoot: string, testDir: string, srcDir: string, contractsDir: string,
  standards: StandardsOptions | null, without: Without,
): RunResult {
  let contractCount: number
  try {
    const contracts = loadContracts(contractsDir)
    gates.validateContracts?.(contracts)
    contractCount = contracts.length
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return { lines: [`contracts: ${message}`], exitCode: 1, dropped: 0 }
  }

  const lines = [`contracts: ${contractCount} parsed`]

  if (!existsSync(srcDir)) {
    lines.push(`G1, G2, G3, G4: ${displayRoot}/ does not exist yet; nothing to check`)
    lines.push(...designLines(gates, srcDir, contractsDir))
    return { lines, exitCode: 0, dropped: 0 }
  }

  const rules = ruleSwitch(without, gates.classify)
  const g1 = rules.keep(gates.checkModules(srcDir, contractsDir))
  const g2 = rules.keep(gates.checkLayers(srcDir, contractsDir))
  const g3 = rules.keep(gates.checkEvents(srcDir, contractsDir))
  const g4 = rules.keep(gates.checkData(srcDir, contractsDir))
  const g6 = standards === null
    ? []
    : rules.keep(gates.checkClones(standards.cloneRoots, standards.repo, standards.cloneExceptions, standards.today))
  const g8 = standards === null
    ? []
    : rules.keep(gates.checkStandards(srcDir, testDir, standards.repo))

  for (const violation of [...g1, ...g2, ...g3, ...g4]) {
    lines.push(
      `${violation.gate} ${displayRoot}/${violation.file}:${violation.line}: ${violation.message}`,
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
  lines.push(...designLines(gates, srcDir, contractsDir))
  const failures = g1.length + g2.length + g3.length + g4.length + g6.length + g8.length
  return { lines, exitCode: failures > 0 ? 1 : 0, dropped: rules.dropped() }
}

/**
 * P9-6: the C# app in `repo` against the same contracts (D39), and a C# test for every Node test. D50: the C#
 * tests only read files (G8 rule 5's twin). No lines when apps/dotnet/src does not exist.
 */
export function runDotnet(repo: string, contractsDir: string, without: Without = null): RunResult {
  return dotnetReport(repo, contractsDir, without, 'apps/dotnet/src', 'apps/dotnet/tests', (src, contracts) => {
    const result = extractDotnet(src, contracts)
    return { violations: result.violations, summary: dotnetSummaryLines(result) }
  }, checkDotnetTests, checkParity, kindOf)
}

export function dotnetReport(repo: string, contractsDir: string, without: Without, sourceRoot: string, testsRoot: string,
  extract: (src: string, contracts: string) => { violations: ReturnType<typeof checkDotnetTests>; summary: string[] },
  checkTests: typeof checkDotnetTests, parityFor: (repo: string) => ReturnType<typeof checkParity>,
  classify: typeof kindOf): RunResult {
  const dotnetSrc = path.join(repo, sourceRoot)
  if (!existsSync(dotnetSrc)) return { lines: [], exitCode: 0, dropped: 0 }
  const rules = ruleSwitch(without, classify)
  const dotnet = extract(dotnetSrc, contractsDir)
  const sources = rules.keep(dotnet.violations)
  const tests = rules.keep(checkTests(path.join(repo, testsRoot)))
  const parity = parityFor(repo)
  const parityViolations = rules.keep(parity.violations)
  const lines = [
    ...sources.map((violation) => `DOTNET ${sourceRoot}/${violation.file}:${violation.line}: ${violation.message}`),
    ...tests.map((violation) => `DOTNET ${testsRoot}/${violation.file}:${violation.line}: ${violation.message}`),
    ...parityViolations.map((violation) => `PARITY ${violation.text}`),
    `PARITY skipped ${parity.skipped} Node tests with computed names`,
    ...dotnet.summary,
  ]
  const dotnetCount = sources.length + tests.length
  lines.push(`DOTNET: ${dotnetCount} violation(s); PARITY: ${parityViolations.length} violation(s)`)
  return { lines, exitCode: dotnetCount + parityViolations.length > 0 ? 1 : 0, dropped: rules.dropped() }
}

if (import.meta.main) {
  const repo = path.resolve(import.meta.dirname, '../../../..')
  const contractsDir = path.join(repo, 'docs/architecture')
  const without = parseWithout(process.argv.slice(2))
  const node = runAll(
    path.join(repo, 'apps/node/src'),
    contractsDir,
    repositoryStandards(repo, new Date().toISOString().slice(0, 10)),
    without,
  )
  for (const line of node.lines) {
    console.log(line)
  }
  const dotnet = runDotnet(repo, contractsDir, without)
  for (const line of dotnet.lines) {
    console.log(line)
  }
  if (without !== null) console.log(droppedLine(without, node.dropped + dotnet.dropped))
  process.exitCode = Math.max(node.exitCode, dotnet.exitCode)
}
