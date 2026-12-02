// The same inputs are handed to each implementation as individual named cases during V-7.
// Returns and refusals stay observable separately, including when a later gate still succeeds.
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'

import { runAll, runDotnet } from '../fixtures/v7-legacy/all.ts'
import { extractContracts, loadContracts } from '../contracts.ts'
import { extractDotnet } from '../fixtures/v7-legacy/dotnet-extract.ts'
import { checkDotnetTests } from '../fixtures/v7-legacy/dotnet-tests.ts'
import { extractActual, renderActual } from '../fixtures/v7-legacy/extract.ts'
import { checkModules } from '../fixtures/v7-legacy/g1-modules.ts'
import { checkLayers } from '../fixtures/v7-legacy/g2-layers.ts'
import { checkEvents } from '../fixtures/v7-legacy/g3-events.ts'
import { checkData } from '../fixtures/v7-legacy/g4-data.ts'
import { findClones } from '../fixtures/v7-legacy/g6-clones.ts'
import { checkStandards } from '../fixtures/v7-legacy/g8-standards.ts'
import { buildImportGraph, scanSource, type ImportGraph } from '../fixtures/v7-legacy/imports.ts'
import type { Scanned } from '../scanned.ts'
import { locate } from '../fixtures/v7-legacy/layout.ts'
import { checkParity } from '../fixtures/v7-legacy/test-parity.ts'

export const legacy = { runAll, runDotnet, extractContracts, loadContracts, extractDotnet, checkDotnetTests,
  extractActual, renderActual, checkModules, checkLayers, checkEvents, checkData, findClones, checkStandards,
  buildImportGraph, scanSource, locate, checkParity }

type Surface = Omit<typeof legacy, 'buildImportGraph' | 'scanSource'> & {
  buildImportGraph(srcDir: string): ImportGraph<string>
  scanSource(text: string, file: string): Scanned<string>
}
export type CorpusCase = { id: string; run: (gates: Surface) => unknown; configured: boolean }

export function filesBelow(root: string): string[] {
  return readdirSync(root, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(root, path.join(entry.parentPath, entry.name))).sort()
}

export function fixtureFiles(fixtures: string): string[] {
  return filesBelow(fixtures).filter(file => !file.startsWith('v7-legacy/'))
}

export function corpus(repo: string, commit: string): CorpusCase[] {
  const contracts = path.join(repo, 'docs/architecture')
  const fixtures = path.join(repo, 'tools/verify/fixtures')
  const cases: CorpusCase[] = []
  function add(id: string, run: CorpusCase['run'], configured = false): void {
    cases.push({ id, run, configured })
  }
  function node(id: string, src: string): void {
    for (const op of ['checkModules', 'checkLayers', 'checkEvents', 'checkData', 'extractActual'] as const) {
      add(id + '/' + op, (g) => g[op](src, contracts), true)
    }
    add(id + '/report', (g) => g.runAll(src, contracts), true)
    add(id + '/model', (g) => g.renderActual(g.extractActual(src, contracts), commit), true)
  }
  function scan(id: string, root: string, file: string): void {
    const full = path.join(root, file)
    add(id + '/scan/' + file, (g) => g.scanSource(readFileSync(full, 'utf8'), file), true)
    add(id + '/locate/' + file, (g) => g.locate(full, root), true)
  }

  const src = path.join(repo, 'apps/node/src')
  const tests = path.join(repo, 'apps/node/test')
  node('real/node', src)
  for (const [id, root] of [['real/src', src], ['real/test', tests]] as const) {
    for (const file of filesBelow(root).filter((name) => name.endsWith('.ts'))) scan(id, root, file)
  }
  add('real/contracts', (g) => g.loadContracts(contracts))
  add('real/standards', (g) => g.checkStandards(src, tests, repo), true)
  add('real/dotnet', (g) => g.extractDotnet(path.join(repo, 'apps/dotnet/src'), contracts), true)
  add('real/dotnet-tests', (g) => g.checkDotnetTests(path.join(repo, 'apps/dotnet/tests')), true)
  add('real/parity', (g) => g.checkParity(repo), true)
  add('real/dotnet-report', (g) => g.runDotnet(repo, contracts), true)

  const projects = new Set<string>()
  for (const file of fixtureFiles(fixtures)) {
    const [group, project] = file.split('/')
    if (!group || !project) throw new Error('unexpected fixture path ' + file)
    if (file.endsWith('.md')) {
      add(file, (g) => g.extractContracts(readFileSync(path.join(fixtures, file), 'utf8'), file))
    } else {
      projects.add(group === 'good' ? group : group + '/' + project)
      if (file.endsWith('.ts')) {
        const split = file.indexOf('/src/')
        const prefix = split < 0 ? file.slice(0, file.lastIndexOf('/') + 1) : file.slice(0, split + 5)
        scan('fixture/' + prefix.slice(0, -1), path.join(fixtures, prefix), file.slice(prefix.length))
      }
    }
  }
  add('duplicate-across/load', (g) => g.loadContracts(path.join(fixtures, 'duplicate-across')))
  for (const project of projects) {
    const root = path.join(fixtures, project)
    const source = path.join(root, 'src')
    if (project.startsWith('g6/')) add(project + '/clones', (g) => g.findClones([root], root), true)
    else if (project.startsWith('imports/')) add(project + '/graph', (g) => g.buildImportGraph(source), true)
    else if (project.startsWith('g8/')) add(project + '/standards', (g) => g.checkStandards(source, path.join(root, 'checks'), root), true)
    else node(project, source)
  }
  return cases
}
