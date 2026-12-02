import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { readConfigFile } from './engine/config-data.ts'
import { validateLibraryConfig } from './engine/config.ts'
import { configuredFlows, type FlowRecord } from './engine/flows.ts'
import { compareOutcomes } from './test-support/gate-cases.ts'

test('G5 follows the newsroom diagram root and web participant in both recording modes', () => {
  const fixtures = path.join(import.meta.dirname, 'migration')
  const config = validateLibraryConfig(readConfigFile(fixtures, 'newsroom-policy.json'))
  const flows = configuredFlows(config)
  const root = mkdtempSync(path.join(tmpdir(), 'newsroom-flows-'))
  try {
    const diagrams = path.join(root, config.roots.contracts)
    mkdirSync(diagrams, { recursive: true })
    cpSync(path.join(fixtures, 'release-edition.md'), path.join(diagrams, 'release-edition.md'), { recursive: false })
    const designed = flows.loadRepositoryFlows(root)
    const [pilot] = designed
    assert.ok(pilot?.pilot && designed.length === 1)
    const flow = 'release-edition'
    const request: FlowRecord = { flow, seq: 1, sender: 'actor', receiver: 'proof',
      kind: 'call', name: 'POST /edition', publication: null }
    const dispatch: FlowRecord = { flow, seq: 2, sender: 'proof', receiver: 'story',
      kind: 'call', name: 'ReleaseEdition', publication: null }
    const delivery: FlowRecord = { flow, seq: 3, sender: 'story', receiver: 'feed',
      kind: 'event', name: 'EditionReleased', publication: 'issue-42' }
    const http = [request, dispatch, delivery]
    const useCase = [{ ...dispatch, seq: 1, sender: 'actor' }, { ...delivery, seq: 2 }]
    for (const [mode, records] of [['full', http], ['from-use-case', useCase]] as const) {
      const entries = [{ name: flow + '.jsonl', text: records.map(record => JSON.stringify(record)).join('\n') }]
      assert.deepEqual(flows.checkAppFlows(designed, 'news', mode, 'logs/news', entries), {
        lines: ['design vs tests: news flows 1/1'], failed: false,
      })
    }

    // Drop a real delivery while keeping policy fixed. G5 reports the missing record in either mode.
    for (const [mode, records, position] of [['full', http, 3], ['from-use-case', useCase, 2]] as const) {
      assert.deepEqual(flows.compareFlow(pilot.contract, records.slice(0, -1), mode), [{
        flow, position, expected: 'story-->>feed: EditionReleased (line 15)', recorded: 'nothing',
      }])
    }

    // Hold the diagram and records fixed. Removing just the endpoint binding breaks the use-case
    // projection while a full recording is unaffected.
    const changed = configuredFlows(validateLibraryConfig({ ...config, flows: { webParticipants: [] } }))
    assert.deepEqual(changed.compareFlow(pilot.contract, http, 'full'), [])
    const compare = () => changed.compareFlow(pilot.contract, useCase, 'from-use-case')
    assert.deepEqual(compare(), [{ flow, position: 1, expected: 'actor->>proof: POST /edition (line 13)',
      recorded: 'actor->>story: ReleaseEdition' }])
    const differences: string[] = []
    assert.throws(() => compareOutcomes('newsroom web participant',
      () => flows.compareFlow(pilot.contract, useCase, 'from-use-case'), compare, differences), /gate results differ/)
    assert.deepEqual(differences, ['newsroom web participant'])
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('the standalone G5 command compares emitted files in the requested modes without installing TypeScript', async () => {
  const root = mkdtempSync(path.join(tmpdir(), 'flows-command-'))
  const verifier = path.join(root, 'tools/verify')
  const logs = path.join(root, 'logs')
  try {
    cpSync(import.meta.dirname, verifier, { recursive: true,
      filter: file => !['fixtures', 'migration', 'test-support'].includes(path.basename(file)) && !file.endsWith('.test.ts') })
    const contracts = path.join(root, 'docs/architecture')
    mkdirSync(contracts, { recursive: true })
    const diagram = readFileSync(path.join(import.meta.dirname, 'migration/release-edition.md'), 'utf8')
    writeFileSync(path.join(contracts, 'release-edition.md'), diagram.replaceAll('proof', 'patronprofile'))

    function run(status: number, args = ['--logs', logs, '--app', 'node=full', '--app', 'dotnet=from-use-case']) {
      const child = spawnSync(process.execPath, ['--disallow-code-generation-from-strings', path.join(verifier, 'flows.ts'), ...args],
        { cwd: root, encoding: 'utf8', env: { PATH: process.env.PATH ?? '' } })
      if (child.error) throw child.error
      assert.equal(child.status, status, child.stdout + child.stderr)
      return child.stdout
    }

    const absent = run(1)
    for (const app of ['node', 'dotnet']) {
      assert.ok(absent.includes('FLOWS ' + app + ': ' + path.join(logs, app) + ' does not exist'))
      assert.ok(absent.includes('FLOWS ' + app + ' release-edition: a pilot flow has no log'))
      mkdirSync(path.join(logs, app), { recursive: true })
    }
    const flow = 'release-edition'
    function call(seq: number, sender: string, receiver: string, name: string) {
      return JSON.stringify({ flow, seq, sender, receiver, kind: 'call', name, publication: null })
    }
    function delivery(seq: number) {
      return JSON.stringify({ flow, seq, sender: 'story', receiver: 'feed', kind: 'event', name: 'EditionReleased', publication: '42' })
    }
    writeFileSync(path.join(logs, 'node', flow + '.jsonl'), [call(1, 'actor', 'patronprofile', 'POST /edition'),
      call(2, 'patronprofile', 'story', 'ReleaseEdition'), delivery(3)].join('\n'))
    writeFileSync(path.join(logs, 'dotnet', flow + '.jsonl'), [call(1, 'actor', 'story', 'ReleaseEdition'), delivery(2)].join('\n'))
    const matched = 'design vs tests: node flows 1/1\ndesign vs tests: dotnet flows 1/1\n'
    assert.equal(run(0), matched)

    // Model a reviewed policy update in this isolated repository. The new projection must supply
    // both the app-facing API's finding and the CLI's printed result for these unchanged logs.
    const policyFile = path.join(verifier, 'config/library.json')
    const adapter = path.join(verifier, 'repository-build-target.ts')
    const original = readFileSync(policyFile, 'utf8')
    const policy = validateLibraryConfig(JSON.parse(original))
    policy.flows.webParticipants = []
    const changed = JSON.stringify(policy)
    const hash = (bytes: string) => createHash('sha256').update(bytes).digest('hex')
    writeFileSync(policyFile, changed)
    // A broken diagram must not mask a changed policy file before its digest is reviewed.
    const contract = path.join(contracts, 'release-edition.md')
    const valid = readFileSync(contract, 'utf8')
    writeFileSync(contract, valid.replace('pilot: yes', 'pilot: invalid'))
    assert.equal(run(1, []), 'flows: usage: node tools/verify/flows.ts --logs <dir> --app <app>=full|from-use-case [--app ...]\n')
    assert.equal(run(1), 'flows: build configuration differs from its reviewed snapshot: library.json\n')
    writeFileSync(policyFile, original)
    assert.match(run(1), /the front matter must say/)
    writeFileSync(contract, valid)
    writeFileSync(policyFile, changed)
    writeFileSync(adapter, readFileSync(adapter, 'utf8').replace(hash(original), hash(changed)))
    const facade: typeof import('./flows.ts') = await import(path.join(verifier, 'flows.ts'))
    assert.deepEqual([...facade.WEB_PARTICIPANTS], [])
    const designed = facade.loadFlows(contracts)
    const [pilot] = designed
    assert.ok(pilot?.pilot)
    const log = path.join(logs, 'dotnet', flow + '.jsonl')
    const text = readFileSync(log, 'utf8')
    const expected = 'actor->>patronprofile: POST /edition (line 13)'
    const recorded = 'actor->>story: ReleaseEdition'
    assert.deepEqual(facade.compareFlow(pilot.contract, facade.readFlowLog(text, log), 'from-use-case'),
      [{ flow, position: 1, expected, recorded }])
    const finding = 'FLOWS dotnet release-edition: record 1: the diagram expects ' + expected + ', recorded ' + recorded
    const lines = [finding, 'design vs tests: dotnet flows 1/1']
    assert.deepEqual(facade.checkAppFlows(designed, 'dotnet', 'from-use-case', path.dirname(log),
      [{ name: path.basename(log), text }]), { failed: true, lines })
    assert.ok(run(1).startsWith(['design vs tests: node flows 1/1', ...lines,
      'flows: V-7: flow results differ from the original for dotnet=from-use-case'].join('\n')))
  } finally { rmSync(root, { recursive: true, force: true }) }
})
