import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { gateCases } from './test-support/gate-cases.ts'

import * as legacyContracts from './contracts.ts'
import { ContractError } from './contracts.ts'
import type {
  FlowchartContract,
  SequenceContract,
} from './contracts.ts'

const cases = gateCases(import.meta.filename)
const test = cases.test
const extractContracts = cases.entry(legacyContracts.extractContracts)
const loadContracts = cases.entry(legacyContracts.loadContracts)
const requireContract = cases.entry(legacyContracts.requireContract)

const architectureDir = path.resolve(import.meta.dirname, '../../docs/architecture')
const fixtureDir = path.join(import.meta.dirname, 'fixtures/contracts')
const okFixtureDir = path.join(import.meta.dirname, 'fixtures/ok')
const duplicateAcrossDir = path.join(import.meta.dirname, 'fixtures/duplicate-across')

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function expectContractError(
  run: () => unknown,
  file: string,
  line: number,
  message: string | RegExp,
): void {
  try {
    run()
  } catch (error) {
    assert.ok(error instanceof ContractError, `expected ContractError, got ${String(error)}`)
    assert.match(
      error.message,
      new RegExp(`^${escapeRegExp(file)}:${line}: `),
    )
    if (typeof message === 'string') {
      assert.ok(
        error.message.includes(message),
        `expected message to contain "${message}", got "${error.message}"`,
      )
    } else {
      assert.match(error.message, message)
    }
    return
  }
  assert.fail(`expected ${file}:${line} to be rejected`)
}

test('A: real contracts have the documented shapes', async (t) => {
  const contracts = loadContracts(architectureDir)

  await t.test('modules.md: modules has 6 edges, lending-components has 16', () => {
    const modules = requireContract(contracts, 'flowchart', 'modules') as FlowchartContract
    const lendingComponents = requireContract(
      contracts,
      'flowchart',
      'lending-components',
    ) as FlowchartContract
    assert.equal(modules.edges.length, 6)
    assert.equal(lendingComponents.edges.length, 16)
  })

  await t.test('layers.md: layers has the documented edges and lines', () => {
    const layers = requireContract(contracts, 'flowchart', 'layers') as FlowchartContract
    assert.deepEqual(layers.edges, [
      { from: 'application', to: 'domain', line: 13 },
      { from: 'infrastructure', to: 'application', line: 14 },
      { from: 'infrastructure', to: 'domain', line: 15 },
      { from: 'web', to: 'application', line: 16 },
      { from: 'web', to: 'domain', line: 17 },
    ])
  })

  await t.test('events.md: events has 26 edges and 13 event nodes', () => {
    const events = requireContract(contracts, 'flowchart', 'events') as FlowchartContract
    assert.equal(events.edges.length, 26)
    assert.equal(events.eventNodes.length, 13)
  })

  await t.test('data.md: data has 14 edges and 2 database nodes', () => {
    const data = requireContract(contracts, 'flowchart', 'data') as FlowchartContract
    assert.equal(data.edges.length, 14)
    assert.deepEqual(
      data.databaseNodes.map((node) => node.label),
      ['catalogue.db', 'lending.db'],
    )
  })

  await t.test('flows/add-book-instance.md: exact line, actors, participants and messages', () => {
    const file = path.join(architectureDir, 'flows/add-book-instance.md')
    const flow = requireContract(contracts, 'sequence', 'flow', file) as SequenceContract
    assert.equal(flow.line, 9)
    assert.deepEqual(flow.actors, ['Librarian'])
    assert.deepEqual(flow.participants, ['catalogue', 'book'])
    assert.deepEqual(flow.messages, [
      {
        from: 'Librarian',
        to: 'catalogue',
        kind: 'command',
        text: 'AddBookInstance',
        line: 16,
      },
      {
        from: 'catalogue',
        to: 'book',
        kind: 'event',
        text: 'BookInstanceAddedToCatalogue',
        line: 17,
      },
    ])
  })

  await t.test('flows: seven sequence contracts with exact message counts', () => {
    const flows = contracts.filter(
      (contract) => contract.kind === 'sequence',
    ) as SequenceContract[]
    assert.equal(flows.length, 7)

    const byFile = new Map(
      flows.map((flow) => [path.basename(flow.file, '.md'), flow]),
    )

    const expected = {
      'add-book-instance': { messages: 2, commands: 1, events: 1 },
      'cancel-hold': { messages: 5, commands: 3, events: 2 },
      'checkout-and-return': { messages: 8, commands: 4, events: 4 },
      'duplicate-hold': { messages: 12, commands: 5, events: 7 },
      'expire-holds': { messages: 4, commands: 2, events: 2 },
      'place-on-hold': { messages: 5, commands: 3, events: 2 },
      'register-overdue': { messages: 3, commands: 2, events: 1 },
    }

    assert.deepEqual([...byFile.keys()].sort(), Object.keys(expected).sort())

    for (const [name, counts] of Object.entries(expected)) {
      const flow = byFile.get(name)
      assert.ok(flow, `missing sequence contract in ${name}.md`)
      assert.equal(flow.name, 'flow')
      assert.equal(flow.flow, name)
      assert.equal(flow.messages.length, counts.messages, `${name} message count`)
      assert.equal(
        flow.messages.filter((message) => message.kind === 'command').length,
        counts.commands,
        `${name} command count`,
      )
      assert.equal(
        flow.messages.filter((message) => message.kind === 'event').length,
        counts.events,
        `${name} event count`,
      )
    }
  })
})

test('D: docs/architecture has exactly 12 contracts', () => {
  assert.equal(loadContracts(architectureDir).length, 12)
})

test('D: requireContract throws for a missing name', () => {
  const contracts = loadContracts(architectureDir)
  assert.throws(
    () => requireContract(contracts, 'flowchart', 'no-such-contract'),
    /missing contract no-such-contract/,
  )
})

test('B: every broken fixture is rejected at the expected line', () => {
  const cases = [
    {
      name: 'missing-test-line.md',
      line: 6,
      message: /%% test:/,
    },
    {
      name: 'flow-name-not-file-name.md',
      line: 6,
      message: "the file's name (flow-name-not-file-name)",
    },
    {
      name: 'test-path-not-flow-name.md',
      line: 6,
      message: '"%% test: <flow-name>"',
    },
    {
      name: 'unknown-line.md',
      line: 6,
      message: 'unsupported line',
    },
    {
      name: 'sequence-unknown-line.md',
      line: 9,
      message: 'unsupported line',
    },
    {
      name: 'event-label-mismatch.md',
      line: 6,
      message: /event node/,
    },
    {
      name: 'undeclared-participant.md',
      line: 9,
      message: 'undeclared participant',
    },
    {
      name: 'undeclared-sender.md',
      line: 9,
      message: 'undeclared participant',
    },
    {
      name: 'empty-message-text.md',
      line: 9,
      message: 'message text must not be empty',
    },
    {
      name: 'duplicate-name.md',
      line: 9,
      message: 'duplicate contract name',
    },
    {
      name: 'malformed-marker.md',
      line: 5,
      message: 'malformed contract marker',
    },
    {
      name: 'malformed-marker-space.md',
      line: 5,
      message: 'malformed contract marker',
    },
    { name: 'marker-case.md', line: 5, message: 'malformed contract marker' },
    { name: 'unsupported-diagram-type.md', line: 4, message: 'unsupported diagram type for contract' },
    { name: 'unterminated-block.md', line: 3, message: 'unterminated mermaid block' },
    { name: 'duplicate-declaration.md', line: 9, message: 'duplicate actor or participant name' },
    { name: 'sequence-not-flow.md', line: 5, message: 'sequence contract must be named "flow"' },
    { name: 'flowchart-named-flow.md', line: 5, message: 'flowchart contract must not be named "flow"' },
  ]

  const fixtureNames = readdirSync(fixtureDir)
    .filter((entry) => entry.endsWith('.md'))
    .sort()
  assert.deepEqual(fixtureNames, cases.map((fixture) => fixture.name).sort())

  for (const fixture of cases) {
    const file = path.join(fixtureDir, fixture.name)
    const markdown = readFileSync(file, 'utf8')
    expectContractError(
      () => extractContracts(markdown, file),
      file,
      fixture.line,
      fixture.message,
    )
  }
})

test('B: a contract name duplicated across files fails on the later file', () => {
  expectContractError(
    () => loadContracts(duplicateAcrossDir),
    path.join(duplicateAcrossDir, 'b.md'),
    3,
    'duplicate contract name',
  )
})

test('C: example and unmarked mermaid blocks are ignored', () => {
  const exampleBlock = [
    '# Example',
    '',
    '```mermaid',
    'flowchart LR',
    '  %% example',
    '  a --> b',
    '```',
  ].join('\n')
  assert.deepEqual(extractContracts(exampleBlock, 'example.md'), [])

  const unmarkedBlock = [
    '# Prose diagram',
    '',
    '```mermaid',
    'flowchart TB',
    '  user([Patron]) -- "asks" --> app',
    '```',
  ].join('\n')
  assert.deepEqual(extractContracts(unmarkedBlock, 'prose.md'), [])
})

test('C: a mermaid block inside another fence is not a contract', () => {
  const file = path.join(okFixtureDir, 'nested-fence.md')
  const markdown = readFileSync(file, 'utf8')
  assert.deepEqual(extractContracts(markdown, file), [])
})

cases.verifyInventory()
