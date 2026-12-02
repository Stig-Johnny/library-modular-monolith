import { runAll, repositoryStandards } from '../all.ts'
import { checkModules } from '../g1-modules.ts'
import { checkLayers } from '../g2-layers.ts'
import { checkEvents } from '../g3-events.ts'
import { checkData } from '../g4-data.ts'
import { findClones, checkClones } from '../g6-clones.ts'
import { checkStandards } from '../g8-standards.ts'
import { extractActual, renderActual, summaryLines } from '../extract.ts'
import { locate } from '../layout.ts'
import { scanSource, scanImports, buildImportGraph } from '../imports.ts'
import { scanTree } from '../source.ts'

/** Exercise the shipped facades on the configured side of every comparison. */
export const candidate = {
  runAll, repositoryStandards, checkModules, checkLayers, checkEvents,
  checkData, findClones, checkClones, checkStandards, extractActual,
  renderActual, summaryLines, locate, scanSource, scanImports,
  buildImportGraph, scanTree,
}
