import path from 'node:path'
import { nodeReport, type StandardsOptions, type Without } from './engine/report.ts'
import type { Contract } from './contracts.ts'
import { validateConfigContracts, type LibraryConfig } from './engine/config.ts'
import { configuredLayout } from './engine/node-layout.ts'
import { configuredStructure } from './engine/node-structure.ts'
import { configuredReader } from './engine/node-reader.ts'
import { configuredEvents } from './engine/node-events.ts'
import { configuredData } from './engine/node-data.ts'
import { configuredModel } from './engine/node-model.ts'

import { configuredClones } from './engine/clones.ts'
import { configuredStandards } from './engine/node-standards.ts'
import { configuredKind } from './engine/rule-register.ts'

/** Node composition. The caller supplies the validated policy and the stable input tree. */
export function configuredNode(config: LibraryConfig) {
  const reader = configuredReader(config)
  const locate = configuredLayout(config)
  const structure = configuredStructure(config, locate, reader.buildImportGraph)
  const events = configuredEvents(config)
  const data = configuredData(config, locate, reader.buildImportGraph)
  const model = configuredModel(config, locate, reader.buildImportGraph, events.readManifest)
  const gates = { ...structure, ...events, ...data, ...model, ...configuredClones(config),
    classify: configuredKind(config.roots.verifier), checkStandards: configuredStandards(config),
    validateContracts: (contracts: Contract[]) => validateConfigContracts(config, contracts),
    modelLines: (src: string, contracts: string) => model.summaryDiagrams(model.extractDiagrams(src, contracts)) }
  function runAll(src: string, contracts: string, standards: StandardsOptions | null = null, without: Without = null) {
    // Fixture callers supply their own source root. Mirror its location relative to the test root.
    const tests = path.resolve(src, path.relative(config.roots.nodeSource, config.roots.nodeTests))
    return nodeReport(gates, path.basename(config.roots.nodeSource), tests, src, contracts, standards, without)
  }
  return { ...reader, locate, ...gates, runAll }
}
