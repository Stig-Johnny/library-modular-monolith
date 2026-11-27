import { existsSync } from 'node:fs'
import path from 'node:path'

import { loadContracts } from './contracts.ts'
import { extractActual, summaryLines } from './extract.ts'
import { checkModules } from './g1-modules.ts'
import { checkLayers } from './g2-layers.ts'
import { checkEvents } from './g3-events.ts'
import { checkData } from './g4-data.ts'
import { checkClones, loadCloneExceptions, type CloneException } from './g6-clones.ts'
import { checkStandards } from './g8-standards.ts'

/** The design-vs-code lines, or nothing when the source cannot be extracted (the gates report it). */
function designLines(srcDir: string, contractsDir: string): string[] {
  try {
    return summaryLines(extractActual(srcDir, contractsDir))
  } catch {
    return []
  }
}

export type CloneOptions = {
  /** Directories G6 scans; the default is the source directory alone. */
  roots?: string[]
  exceptions?: CloneException[]
  /** YYYY-MM-DD, for exception expiry. */
  today?: string
}

/** Run every gate that exists and format one report line per result. */
export function runAll(
  srcDir: string,
  contractsDir: string,
  clones: CloneOptions = {},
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
  const g6 = checkClones(
    clones.roots ?? [srcDir],
    path.dirname(srcDir),
    clones.exceptions ?? [],
    clones.today ?? '0000-00-00',
  )
  const repoDir = path.dirname(srcDir)
  const g8 = checkStandards(srcDir, path.join(repoDir, 'test'), repoDir)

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

  lines.push(
    `G1: ${g1.length} violation(s); G2: ${g2.length} violation(s); G3: ${g3.length} violation(s); G4: ${g4.length} violation(s); G6: ${g6.length} violation(s); G8: ${g8.length} violation(s)`,
  )
  lines.push(...designLines(srcDir, contractsDir))
  const failures = g1.length + g2.length + g3.length + g4.length + g6.length + g8.length
  return { lines, exitCode: failures > 0 ? 1 : 0 }
}

if (import.meta.main) {
  const repo = path.resolve(import.meta.dirname, '../..')
  const result = runAll(path.join(repo, 'src'), path.join(repo, 'docs/architecture'), {
    roots: [path.join(repo, 'src'), path.join(repo, 'tools/verify')],
    exceptions: loadCloneExceptions(path.join(repo, 'tools/verify/duplicates-baseline.json')),
    today: new Date().toISOString().slice(0, 10),
  })
  for (const line of result.lines) {
    console.log(line)
  }
  process.exitCode = result.exitCode
}
