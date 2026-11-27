import { existsSync } from 'node:fs'
import path from 'node:path'

import { loadContracts } from './contracts.ts'
import { extractActual, summaryLines } from './extract.ts'
import { checkModules } from './g1-modules.ts'
import { checkLayers } from './g2-layers.ts'
import { checkEvents } from './g3-events.ts'
import { checkData } from './g4-data.ts'

/** The design-vs-code lines, or nothing when the source cannot be extracted (the gates report it). */
function designLines(srcDir: string, contractsDir: string): string[] {
  try {
    return summaryLines(extractActual(srcDir, contractsDir))
  } catch {
    return []
  }
}

/** Run every gate that exists and format one report line per result. */
export function runAll(
  srcDir: string,
  contractsDir: string,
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

  for (const violation of [...g1, ...g2, ...g3, ...g4]) {
    lines.push(
      `${violation.gate} src/${violation.file}:${violation.line}: ${violation.message}`,
    )
  }

  lines.push(
    `G1: ${g1.length} violation(s); G2: ${g2.length} violation(s); G3: ${g3.length} violation(s); G4: ${g4.length} violation(s)`,
  )
  lines.push(...designLines(srcDir, contractsDir))
  return { lines, exitCode: g1.length + g2.length + g3.length + g4.length > 0 ? 1 : 0 }
}

if (import.meta.main) {
  const repo = path.resolve(import.meta.dirname, '../..')
  const result = runAll(
    path.join(repo, 'src'),
    path.join(repo, 'docs/architecture'),
  )
  for (const line of result.lines) {
    console.log(line)
  }
  process.exitCode = result.exitCode
}
