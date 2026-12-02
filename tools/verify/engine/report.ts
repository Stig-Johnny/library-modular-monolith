import { existsSync } from 'node:fs'
import path from 'node:path'

import { loadContracts, type Contract } from '../contracts.ts'
import type { Violation } from '../gate.ts'
import type { CloneException, CloneViolation } from './clones.ts'
import type { DotnetViolation } from './dotnet-extraction.ts'
import type { StandardsViolation } from './node-standards.ts'
import type { ParityResult } from './parity.ts'
import type { RuleKind } from './rule-register.ts'

type Classify = (id: string) => RuleKind
type SourceGate = (src: string, contracts: string) => Violation[]

/**
 * D52's switch: `worker` leaves out the violations of the worker rules (tools/verify/rules.ts), null
 * leaves out nothing. The design rules always run, so the switch has no other value.
 */
export type Without = 'worker' | null

export function readWithout(args: string[], usage: string): Without {
  if (args.length === 0) return null
  if (args.length === 2 && args[0] === '--without' && args[1] === 'worker') return 'worker'
  throw new Error(usage)
}

/** Keeps the violations the switch does not leave out and counts the ones it drops. */
function ruleSwitch(without: Without, classify: Classify): { keep<T extends { rule: string }>(violations: T[]): T[]; dropped(): number } {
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
  checkClones(roots: string[], base: string, exceptions: CloneException[], day: string): CloneViolation[]
  checkStandards(src: string, tests: string, base: string): StandardsViolation[]
  classify: Classify
  validateContracts?(contracts: Contract[]): void
  checkModules: SourceGate
  checkLayers: SourceGate
  checkEvents: SourceGate
  checkData: SourceGate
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

/** The result of a run: its report lines, its exit code, and how many violations the switch dropped. */
export type RunResult = { lines: string[]; exitCode: number; dropped: number }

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

export function dotnetReport(repo: string, contractsDir: string, without: Without, sourceRoot: string, testsRoot: string,
  extract: (src: string, contracts: string) => { violations: DotnetViolation[]; summary: string[] },
  checkTests: (tests: string) => DotnetViolation[], parityFor: (repo: string) => ParityResult,
  classify: Classify): RunResult {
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
