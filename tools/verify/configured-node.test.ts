import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { configuredNode } from './configured-node.ts'
import { readConfigFile } from './engine/config-data.ts'
import { validateLibraryConfig, type LibraryConfig } from './engine/config.ts'
import { checkModules } from './g1-modules.ts'
import { checkLayers } from './g2-layers.ts'
import { checkEvents } from './g3-events.ts'
import { checkData } from './g4-data.ts'
import { loadRepositoryConfig } from './repository-config.ts'
import { compareOutcomes } from './test-support/gate-cases.ts'

const repo = path.resolve(import.meta.dirname, '../..')
const spec = path.join(import.meta.dirname, 'migration')

function newsroom() {
  const config = validateLibraryConfig(readConfigFile(spec, 'newsroom-policy.json'))
  const root = mkdtempSync(path.join(tmpdir(), 'newsroom-'))
  const src = path.join(root, config.roots.nodeSource)
  const contracts = path.join(root, config.roots.contracts)
  function write(file: string, text: string) {
    const full = path.join(src, file)
    mkdirSync(path.dirname(full), { recursive: true })
    writeFileSync(full, text)
  }
  try {
    const files: Record<string, string> = JSON.parse(readFileSync(path.join(spec, 'newsroom-sources.json'), 'utf8'))
    for (const [file, text] of Object.entries(files)) write(file, text)
    mkdirSync(contracts, { recursive: true })
    writeFileSync(path.join(contracts, 'contracts.md'), readFileSync(path.join(spec, 'newsroom-contracts.md'), 'utf8'))
    return { root, src, contracts, config, gates: configuredNode(config), write }
  } catch (error) {
    rmSync(root, { recursive: true, force: true })
    throw error
  }
}

test('configured Node gates read a newsroom whose IDs, directories, layers, methods and filenames differ', () => {
  const f = newsroom()
  try {
    const { gates, src, contracts } = f
    const result = gates.runAll(src, contracts)
    assert.equal(result.exitCode, 0, result.lines.join('\n'))
    assert.deepEqual(result.lines.slice(-3), [
      'design vs code: desks 4/4 edges built',
      'design vs code: workgroups 2/3 edges built',
      'design vs code: bulletins 2/2 edges built',
    ])
    const actual = gates.extractActual(src, contracts)
    assert.deepEqual(actual.actual.events, ['PaperLoaded --> story', 'feed --> PaperLoaded'])
    assert.deepEqual(actual.components.notBuilt, ['desk --> proof'])
    const report = gates.renderActual(actual, 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa')
    assert.ok(report.includes('audit/snapshot.ts') && report.includes('## workgroups'))
    assert.deepEqual(gates.locate(path.join(src, 'edition/drafts/records/load.ts'), src),
      { module: 'press', component: 'story', layer: 'storage', role: 'layer' })
  } finally { rmSync(f.root, { recursive: true, force: true }) }
})

test('configured reports reject unresolved contract IDs before scanning or skipping source in either mode', () => {
  const f = newsroom()
  try {
    const file = path.join(f.contracts, 'contracts.md')
    const original = readFileSync(file, 'utf8')
    for (const [before, after, error] of [
      ['boot --> platform', 'boot --> other', 'desks: unknown reference platform'],
      ['screen --> rules', 'other --> rules', 'tiers: unknown reference screen'],
      ['desk --> proof', 'desk --> other', 'workgroups: unknown reference proof'],
      ['%% contract: bulletins', '%% contract: other', 'missing flowchart: bulletins'],
    ] as const) {
      writeFileSync(file, original.replace(before, after))
      for (const source of [f.src, path.join(f.root, 'absent')]) {
        for (const without of [null, 'worker'] as const) {
          assert.deepEqual(f.gates.runAll(source, f.contracts, null, without), {
            lines: ['contracts: ' + error], exitCode: 1, dropped: 0,
          })
        }
      }
    }
  } finally { rmSync(f.root, { recursive: true, force: true }) }
})

test('a change only to newsroom source trips the corresponding configured gate', () => {
  const f = newsroom()
  try {
    const { src, contracts, gates } = f
    f.write('edition/drafts/work.ts', "import '../../dispatch/core/packet.ts'\n")
    assert.ok(gates.checkModules(src, contracts).some(v => v.rule === 'G1-past-face' && v.message.includes('feed.ts')))
    f.write('edition/proofs/work.ts', "import 'node:fs'\n")
    assert.ok(gates.checkLayers(src, contracts).some(v => v.rule === 'G2-builtin' && v.file === 'edition/proofs/work.ts'))
    f.write('edition/routes.ts', 'export const bulletin = { sends: {}, receives: {} } as const\n')
    assert.ok(gates.checkEvents(src, contracts).some(v => v.rule === 'G3-event-edge' && v.message.includes('PaperLoaded')))
    f.write('edition/routes.ts', 'export const bulletin = []\n')
    assert.throws(() => gates.readManifest(path.join(src, 'edition/routes.ts')), /bulletin not in the accepted shape/)
    f.write('edition/drafts/records/load.ts', 'conn.query`SELECT id FROM articles`\n')
    assert.ok(gates.checkData(src, contracts).some(v => v.rule === 'G4-table-owner' && v.message.includes('feed')))
  } finally { rmSync(f.root, { recursive: true, force: true }) }
})

test('an allowed edge to the composition entry still fails G1 and identifies the entry as having no module face', () => {
  const f = newsroom()
  try {
    const file = path.join(f.contracts, 'contracts.md')
    const diagram = readFileSync(file, 'utf8').replace('boot --> feed', 'boot --> feed\n  feed --> boot')
    writeFileSync(file, diagram)
    f.write('dispatch/core/packet.ts', "import '../../launch.ts'\n")
    const findings = f.gates.checkModules(f.src, f.contracts).filter(v => v.file === 'dispatch/core/packet.ts')
    assert.deepEqual(findings, [{ gate: 'G1', rule: 'G1-past-face', file: 'dispatch/core/packet.ts', line: 1,
      message: 'the composition entry has no importable module face: launch.ts' }])
  } finally { rmSync(f.root, { recursive: true, force: true }) }
})

test('changing only policy moves scanner, layer, manifest, and layout decisions', () => {
  const f = newsroom()
  try {
    const changed = structuredClone(f.config)
    changed.node.bindings.checkedCallback = 'reviewedText'
    changed.node.bindings.manifest = 'dispatchList'
    changed.node.builtins.composition = []
    changed.modules.kernel.nodeFace = 'surface.ts'
    const gates = configuredNode(validateLibraryConfig(changed))
    assert.ok(gates.checkData(f.src, f.contracts).some(v => v.rule === 'G4-factory-call' && v.file === 'edition/vault.ts'))
    assert.ok(gates.checkEvents(f.src, f.contracts).some(v => v.rule === 'G3-manifest-shape'))
    assert.ok(gates.checkLayers(f.src, f.contracts).some(v => v.rule === 'G2-builtin' && v.file === 'launch.ts'))
    assert.ok(gates.checkModules(f.src, f.contracts).some(v => v.rule === 'G1-past-face' && v.message.includes('surface.ts')))
  } finally { rmSync(f.root, { recursive: true, force: true }) }
})

type Gate = 'checkModules' | 'checkLayers' | 'checkEvents' | 'checkData'
const original = { checkModules, checkLayers, checkEvents, checkData }
const policyChanges: {
  gate: Gate; fixture: string; rule: string; before: number; after: number
  change: (config: LibraryConfig) => void
}[] = [
  { gate: 'checkModules', fixture: 'g1/commons-past-index', rule: 'G1-past-face', before: 1, after: 0,
    change: config => { config.modules.kernel.nodeFace = 'bus.ts' } },
  { gate: 'checkLayers', fixture: 'g2/domain-uses-fs', rule: 'G2-builtin', before: 1, after: 0,
    change: config => { config.node.builtins.layers.push({ layer: 'domain', imports: ['node:fs'], typeOnly: [] }) } },
  { gate: 'checkEvents', fixture: 'good', rule: 'G3-manifest-shape', before: 0, after: 2,
    change: config => { config.node.bindings.manifest = 'dispatchList' } },
  { gate: 'checkData', fixture: 'good', rule: 'G4-factory-call', before: 0, after: 1,
    change: config => { config.node.bindings.checkedCallback = 'reviewedText' } },
]

for (const { gate, fixture, rule, before, after, change } of policyChanges) {
  test('one policy change exposes a difference in ' + rule, () => {
    const { library } = loadRepositoryConfig(repo)
    const src = path.join(import.meta.dirname, 'fixtures', fixture, 'src')
    const contracts = path.join(repo, library.roots.contracts)
    change(library)
    const configured = configuredNode(validateLibraryConfig(library))
    const left = original[gate](src, contracts)
    const right = configured[gate](src, contracts)
    assert.equal(left.filter(finding => finding.rule === rule).length, before)
    assert.equal(right.filter(finding => finding.rule === rule).length, after)
    const differences: string[] = []
    assert.throws(() => compareOutcomes(rule, () => left, () => right, differences), /gate results differ/)
    assert.deepEqual(differences, [rule])
  })
}
