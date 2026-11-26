import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import {
  ContractError,
  extractContracts,
  loadContracts,
} from './contracts.ts'
import type {
  Contract,
  FlowchartContract,
  SequenceContract,
} from './contracts.ts'

const architectureDir = path.resolve(import.meta.dirname, '../../docs/architecture')
const fixtureDir = path.join(import.meta.dirname, 'fixtures/contracts')
const duplicateAcrossDir = path.join(import.meta.dirname, 'fixtures/duplicate-across')

function findFlowchart(contracts: Contract[], name: string): FlowchartContract {
  const matches = contracts.filter(
    (contract) => contract.kind === 'flowchart' && contract.name === name,
  )
  assert.equal(matches.length, 1, `expected exactly one flowchart contract named "${name}"`)
  return matches[0] as FlowchartContract
}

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
    assert.equal(findFlowchart(contracts, 'modules').edges.length, 6)
    assert.equal(findFlowchart(contracts, 'lending-components').edges.length, 16)
  })

  await t.test('layers.md: layers has 5 edges', () => {
    assert.equal(findFlowchart(contracts, 'layers').edges.length, 5)
  })

  await t.test('events.md: events has 26 edges and 13 event nodes', () => {
    const events = findFlowchart(contracts, 'events')
    assert.equal(events.edges.length, 26)
    assert.equal(events.eventNodes.length, 13)
  })

  await t.test('data.md: data has 14 edges and 2 database nodes', () => {
    const data = findFlowchart(contracts, 'data')
    assert.equal(data.edges.length, 14)
    assert.deepEqual(
      data.databaseNodes.map((node) => node.label),
      ['catalogue.db', 'lending.db'],
    )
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
      assert.equal(flow.test, `test/flows/${name}.test.ts`)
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

test('B: every broken fixture is rejected at the expected line', () => {
  const cases = [
    {
      name: 'missing-test-line.md',
      line: 6,
      message: /%% test:/,
    },
    {
      name: 'bad-test-path.md',
      line: 6,
      message: /\.test\.ts/,
    },
    {
      name: 'unknown-line.md',
      line: 6,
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
    // Added in review: every error path in contracts.ts has a fixture.
    { name: 'marker-case.md', line: 5, message: 'malformed contract marker' },
    { name: 'unsupported-diagram-type.md', line: 4, message: 'unsupported diagram type for contract' },
    { name: 'unterminated-block.md', line: 3, message: 'unterminated mermaid block' },
    { name: 'duplicate-declaration.md', line: 9, message: 'duplicate actor or participant name' },
    { name: 'sequence-not-flow.md', line: 5, message: 'sequence contract must be named "flow"' },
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
