import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { policyCases as gateCases } from './test-support/policy-cases.ts'

import * as legacyContracts from './contracts.ts'
import { ContractError, type SequenceContract } from './contracts.ts'
import * as legacyFlows from './flows.ts'
import { configuredFlows } from './engine/flows.ts'
import { loadReviewedLibraryConfig } from './repository-build-target.ts'
import { FlowLogError, WEB_PARTICIPANTS, type FlowMode, type FlowRecord } from './flows.ts'
import type { FlowRecorder } from '../../apps/node/src/commons/index.ts'

const cases = gateCases(import.meta.filename)
const test = cases.test
const temporary = cases.temporary
const extractContracts = cases.entry(legacyContracts.extractContracts)
const candidate = configuredFlows(loadReviewedLibraryConfig(path.resolve(import.meta.dirname, '../..')))
const checkAppFlows = cases.entry(legacyFlows.checkAppFlows, candidate.checkAppFlows)
const compareFlow = cases.entry(legacyFlows.compareFlow, candidate.compareFlow)
const loadFlows = cases.entry(legacyFlows.loadFlows)
const parseFlowArgs = cases.entry(legacyFlows.parseFlowArgs)
const readFlowLog = cases.entry(legacyFlows.readFlowLog)

const architectureDir = path.resolve(import.meta.dirname, '../../docs/architecture')
const designed = loadFlows(architectureDir)

/** [sender, receiver, kind, name, publication]: one record, its seq taken from its place. */
type Line = [string, string, 'call' | 'event', string, string | null]

function logText(flow: string, lines: Line[]): string {
  return lines
    .map(([sender, receiver, kind, name, publication], index) =>
      `${JSON.stringify({ flow, seq: index + 1, sender, receiver, kind, name, publication })}\n`)
    .join('')
}

function diagram(flow: string): SequenceContract {
  const found = designed.find((candidate) => candidate.contract.flow === flow)
  assert.ok(found, `no diagram for ${flow}`)
  return found.contract
}

function compare(contract: SequenceContract, lines: Line[], mode: FlowMode = 'full') {
  return compareFlow(contract, readFlowLog(logText(contract.flow, lines), `logs/node/${contract.flow}.jsonl`), mode)
}

// docs/architecture/flows/duplicate-hold.md as Node records it: A's publication (A), then B's (B).
const DUPLICATE_HOLD: Line[] = [
  ['actor', 'patron', 'call', 'PlaceOnHold', null],
  ['patron', 'book', 'call', 'FindAvailableBook', null],
  ['actor', 'patron', 'call', 'PlaceOnHold', null],
  ['patron', 'book', 'call', 'FindAvailableBook', null],
  ['patron', 'book', 'event', 'BookPlacedOnHold', 'A'],
  ['patron', 'dailysheet', 'event', 'BookPlacedOnHold', 'A'],
  ['patron', 'book', 'event', 'BookPlacedOnHold', 'B'],
  ['patron', 'dailysheet', 'event', 'BookPlacedOnHold', 'B'],
  ['book', 'patron', 'event', 'BookDuplicateHoldFound', 'D'],
  ['patron', 'patron', 'call', 'CancelDuplicateHold', null],
  ['patron', 'book', 'event', 'BookHoldCanceled', 'C'],
  ['patron', 'dailysheet', 'event', 'BookHoldCanceled', 'C'],
]

/** DUPLICATE_HOLD with the records at the given 0-based places in a new order. */
function reordered(order: number[]): Line[] {
  return order.map((index) => {
    const line = DUPLICATE_HOLD[index]
    assert.ok(line, `no record ${index}`)
    return line
  })
}

// place-on-hold through Node's HTTP endpoint, and through C#'s use case (no endpoint until D-2).
const PLACE_ON_HOLD_HTTP: Line[] = [
  ['actor', 'patronprofile', 'call', 'POST /profiles/{patronId}/holds', null],
  ['patronprofile', 'patron', 'call', 'PlaceOnHold', null],
  ['patron', 'book', 'call', 'FindAvailableBook', null],
  ['patron', 'book', 'event', 'BookPlacedOnHold', 'P'],
  ['patron', 'dailysheet', 'event', 'BookPlacedOnHold', 'P'],
]
const PLACE_ON_HOLD_USE_CASE: Line[] = [
  ['actor', 'patron', 'call', 'PlaceOnHold', null],
  ['patron', 'book', 'call', 'FindAvailableBook', null],
  ['patron', 'book', 'event', 'BookPlacedOnHold', 'P'],
  ['patron', 'dailysheet', 'event', 'BookPlacedOnHold', 'P'],
]

const ADD_BOOK_INSTANCE: Line[] = [
  ['actor', 'catalogue', 'call', 'AddBookInstance', null],
  ['catalogue', 'book', 'event', 'BookInstanceAddedToCatalogue', 'E'],
]

test('G5: the exact duplicate-hold recording passes (every diagram actor is "actor")', () => {
  assert.deepEqual(compare(diagram('duplicate-hold'), DUPLICATE_HOLD), [])
})

test('D10: the receivers of one publication may be recorded in any order', () => {
  assert.deepEqual(compare(diagram('duplicate-hold'), reordered([0, 1, 2, 3, 5, 4, 7, 6, 8, 9, 11, 10])), [])
})

test('D10: a delivery reordered across publications fails', () => {
  assert.deepEqual(compare(diagram('duplicate-hold'), reordered([0, 1, 2, 3, 4, 5, 8, 6, 7, 9, 10, 11])), [{
    flow: 'duplicate-hold',
    position: 7,
    expected: 'patron-->>book, dailysheet: BookPlacedOnHold (lines 23, 24)',
    recorded: 'book-->>patron: BookDuplicateHoldFound (publication D)',
  }])
})

test("D12: B's publication starting before A's is complete fails", () => {
  assert.deepEqual(compare(diagram('duplicate-hold'), reordered([0, 1, 2, 3, 4, 6, 5, 7, 8, 9, 10, 11])), [{
    flow: 'duplicate-hold',
    position: 5,
    expected: 'patron-->>book, dailysheet: BookPlacedOnHold (lines 21, 22)',
    recorded: 'patron-->>book: BookPlacedOnHold (publication A)',
  }])
})

test('G5: a missing event fails at its publication, and a recording that stops early fails', () => {
  assert.deepEqual(compare(diagram('duplicate-hold'), DUPLICATE_HOLD.slice(0, 11)), [{
    flow: 'duplicate-hold',
    position: 11,
    expected: 'patron-->>book, dailysheet: BookHoldCanceled (lines 27, 28)',
    recorded: 'patron-->>book: BookHoldCanceled (publication C)',
  }])
  assert.deepEqual(compare(diagram('duplicate-hold'), DUPLICATE_HOLD.slice(0, 10)), [{
    flow: 'duplicate-hold',
    position: 11,
    expected: 'patron-->>book, dailysheet: BookHoldCanceled (lines 27, 28)',
    recorded: 'nothing',
  }])
})

test('G5: an extra event fails, after the last step or inside a publication', () => {
  assert.deepEqual(
    compare(diagram('duplicate-hold'), [...DUPLICATE_HOLD, ['patron', 'book', 'event', 'BookHoldCanceled', 'X']]),
    [{ flow: 'duplicate-hold', position: 13, expected: 'nothing', recorded: 'patron-->>book: BookHoldCanceled (publication X)' }],
  )
  assert.deepEqual(compare(diagram('place-on-hold'), [
    ...PLACE_ON_HOLD_HTTP,
    ['patron', 'patron', 'event', 'BookPlacedOnHold', 'P'],
  ]), [{
    flow: 'place-on-hold',
    position: 4,
    expected: 'patron-->>book, dailysheet: BookPlacedOnHold (lines 21, 22)',
    recorded: 'patron-->>book, dailysheet, patron: BookPlacedOnHold (publication P)',
  }])
})

test('G5: a call compares sender, receiver and name in strict order', () => {
  assert.deepEqual(compare(diagram('duplicate-hold'), reordered([1, 0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11])), [{
    flow: 'duplicate-hold',
    position: 1,
    expected: 'actor->>patron: PlaceOnHold (line 17)',
    recorded: 'patron->>book: FindAvailableBook',
  }])
})

test('D41: from-use-case passes a C#-shaped place-on-hold log, and full fails it', () => {
  assert.deepEqual(compare(diagram('place-on-hold'), PLACE_ON_HOLD_USE_CASE, 'from-use-case'), [])
  assert.deepEqual(compare(diagram('place-on-hold'), PLACE_ON_HOLD_USE_CASE, 'full'), [{
    flow: 'place-on-hold',
    position: 1,
    expected: 'actor->>patronprofile: POST /profiles/{patronId}/holds (line 18)',
    recorded: 'actor->>patron: PlaceOnHold',
  }])
})

test('D41: full passes the HTTP place-on-hold log, and from-use-case fails it', () => {
  assert.deepEqual(compare(diagram('place-on-hold'), PLACE_ON_HOLD_HTTP, 'full'), [])
  assert.deepEqual(compare(diagram('place-on-hold'), PLACE_ON_HOLD_HTTP, 'from-use-case'), [{
    flow: 'place-on-hold',
    position: 1,
    expected: 'actor->>patron: PlaceOnHold (line 19)',
    recorded: 'actor->>patronprofile: POST /profiles/{patronId}/holds',
  }])
})

test('D12: a repeated receiver starts the next publication (fixture diagram)', () => {
  const [contract] = extractContracts([
    '```mermaid',
    'sequenceDiagram',
    '  %% contract: flow',
    '  %% test: fan-out',
    '  participant a',
    '  participant b',
    '  participant c',
    '  a-->>b: Shipped',
    '  a-->>c: Shipped',
    '  a-->>b: Shipped',
    '```',
  ].join('\n'), 'fixtures/fan-out.md')
  assert.ok(contract?.kind === 'sequence')
  const first: Line = ['a', 'b', 'event', 'Shipped', '1']
  const second: Line = ['a', 'c', 'event', 'Shipped', '1']
  const third: Line = ['a', 'b', 'event', 'Shipped', '2']
  assert.deepEqual(compare(contract, [second, first, third]), [])
  assert.deepEqual(compare(contract, [first, third, second]), [{
    flow: 'fan-out',
    position: 1,
    expected: 'a-->>b, c: Shipped (lines 8, 9)',
    recorded: 'a-->>b: Shipped (publication 1)',
  }])
  // One publication delivered twice to b is not two publications.
  assert.deepEqual(compare(contract, [first, second, first]), [{
    flow: 'fan-out',
    position: 1,
    expected: 'a-->>b, c: Shipped (lines 8, 9)',
    recorded: 'a-->>b, c, b: Shipped (publication 1)',
  }])
})

test('G5: a log line that is not exactly one record fails at its line', () => {
  const file = 'logs/node/place-on-hold.jsonl'
  const good = '{"flow":"place-on-hold","seq":1,"sender":"actor","receiver":"patron","kind":"call","name":"PlaceOnHold","publication":null}\n'
  const cases: Array<[string, string]> = [
    ['not json', 'not a JSON object'],
    ['[1]', 'not a JSON object'],
    ['', 'not a JSON object'],
    ['{"flow":"place-on-hold","seq":2,"sender":"actor","receiver":"patron","kind":"call","name":"PlaceOnHold"}', 'the keys must be exactly flow, kind, name, publication, receiver, sender, seq'],
    ['{"flow":"place-on-hold","seq":2,"sender":"actor","receiver":"patron","kind":"call","name":"PlaceOnHold","publication":null,"at":1}', 'the keys must be exactly flow, kind, name, publication, receiver, sender, seq'],
    ['{"flow":"cancel-hold","seq":2,"sender":"actor","receiver":"patron","kind":"call","name":"PlaceOnHold","publication":null}', 'flow must be "place-on-hold", the log file\'s name'],
    ['{"flow":"place-on-hold","seq":3,"sender":"actor","receiver":"patron","kind":"call","name":"PlaceOnHold","publication":null}', 'seq must be 2, the record\'s line'],
    ['{"flow":"place-on-hold","seq":"2","sender":"actor","receiver":"patron","kind":"call","name":"PlaceOnHold","publication":null}', 'seq must be 2, the record\'s line'],
    ['{"flow":"place-on-hold","seq":2,"sender":"","receiver":"patron","kind":"call","name":"PlaceOnHold","publication":null}', 'sender, receiver and name must be non-empty strings'],
    ['{"flow":"place-on-hold","seq":2,"sender":"actor","receiver":"patron","kind":"call","name":"PlaceOnHold","publication":"P"}', 'kind must be "call" with publication null, or "event" with the event id as publication'],
    ['{"flow":"place-on-hold","seq":2,"sender":"patron","receiver":"book","kind":"event","name":"BookPlacedOnHold","publication":null}', 'kind must be "call" with publication null, or "event" with the event id as publication'],
    ['{"flow":"place-on-hold","seq":2,"sender":"patron","receiver":"book","kind":"query","name":"FindAvailableBook","publication":null}', 'kind must be "call" with publication null, or "event" with the event id as publication'],
  ]
  assert.equal(readFlowLog(good, file).length, 1)
  for (const [line, message] of cases) {
    assert.throws(
      () => readFlowLog(`${good}${line}\n`, file),
      (error: unknown) => error instanceof FlowLogError && error.message === `${file}:2: ${message}`,
      line,
    )
  }
})

test('G5: an empty log text holds no records, and a log without a final newline is read', () => {
  assert.deepEqual(readFlowLog('', 'logs/node/place-on-hold.jsonl'), [])
  assert.equal(readFlowLog(logText('add-book-instance', ADD_BOOK_INSTANCE).trimEnd(), 'logs/node/add-book-instance.jsonl').length, 2)
})

test('G5: every pilot log matching its diagram passes, and a missing non-pilot log is only counted', () => {
  const result = checkAppFlows(designed, 'node', 'full', 'logs/node', [
    { name: 'add-book-instance.jsonl', text: logText('add-book-instance', ADD_BOOK_INSTANCE) },
    { name: 'duplicate-hold.jsonl', text: logText('duplicate-hold', DUPLICATE_HOLD) },
    { name: 'place-on-hold.jsonl', text: logText('place-on-hold', PLACE_ON_HOLD_HTTP) },
  ])
  assert.deepEqual(result, { lines: ['design vs tests: node flows 3/7'], failed: false })
})

test('G5: a pilot flow without a log fails', () => {
  const result = checkAppFlows(designed, 'node', 'full', 'logs/node', [
    { name: 'place-on-hold.jsonl', text: logText('place-on-hold', PLACE_ON_HOLD_HTTP) },
  ])
  assert.deepEqual(result, {
    lines: [
      'FLOWS node add-book-instance: a pilot flow has no log',
      'FLOWS node duplicate-hold: a pilot flow has no log',
      'design vs tests: node flows 1/7',
    ],
    failed: true,
  })
})

test('G5: an empty log, an unknown flow, a malformed log, a difference and a stray file each fail', () => {
  const result = checkAppFlows(designed, 'dotnet', 'from-use-case', 'logs/dotnet', [
    { name: 'place-on-hold.jsonl', text: logText('place-on-hold', PLACE_ON_HOLD_HTTP) },
    { name: 'add-book-instance.jsonl', text: '' },
    { name: 'lend-a-unicorn.jsonl', text: logText('lend-a-unicorn', ADD_BOOK_INSTANCE) },
    { name: 'duplicate-hold.jsonl', text: 'oops\n' },
    { name: 'notes.txt', text: 'x' },
    { name: 'cancel-hold.jsonl', text: null },
  ])
  assert.deepEqual(result, {
    lines: [
      'FLOWS dotnet add-book-instance: the log records nothing',
      'FLOWS dotnet cancel-hold.jsonl: not a flow log (a file named <flow-name>.jsonl)',
      'FLOWS dotnet duplicate-hold: logs/dotnet/duplicate-hold.jsonl:1: not a JSON object',
      'FLOWS dotnet lend-a-unicorn: no diagram names this flow',
      'FLOWS dotnet notes.txt: not a flow log (a file named <flow-name>.jsonl)',
      'FLOWS dotnet place-on-hold: record 1: the diagram expects actor->>patron: PlaceOnHold (line 19), ' +
        'recorded actor->>patronprofile: POST /profiles/{patronId}/holds',
      'design vs tests: dotnet flows 3/7',
    ],
    failed: true,
  })
})

test('G5: an app named on the command line whose log directory does not exist fails', () => {
  assert.deepEqual(checkAppFlows(designed, 'dotnet', 'from-use-case', 'logs/dotnet', null), {
    lines: [
      'FLOWS dotnet: logs/dotnet does not exist',
      'FLOWS dotnet add-book-instance: a pilot flow has no log',
      'FLOWS dotnet duplicate-hold: a pilot flow has no log',
      'FLOWS dotnet place-on-hold: a pilot flow has no log',
      'design vs tests: dotnet flows 0/7',
    ],
    failed: true,
  })
})

test('G5: the real diagrams name seven flows, three of them pilots', () => {
  assert.deepEqual(designed.map((flow) => flow.contract.flow), [
    'add-book-instance', 'cancel-hold', 'checkout-and-return', 'duplicate-hold', 'expire-holds',
    'place-on-hold', 'register-overdue',
  ])
  assert.deepEqual(
    designed.filter((flow) => flow.pilot).map((flow) => flow.contract.flow),
    ['add-book-instance', 'duplicate-hold', 'place-on-hold'],
  )
})

test('G5: a flow file without a pilot flag, or two diagrams for one flow, fail', () => {
  const dir = temporary('flows-')
  const flowFile = (flow: string, frontMatter: string): string =>
    `---\n${frontMatter}---\n\n\`\`\`mermaid\nsequenceDiagram\n  %% contract: flow\n  %% test: ${flow}\n  actor Member\n  participant book\n  Member->>book: Do\n\`\`\`\n`
  try {
    writeFileSync(path.join(dir, 'lend.md'), flowFile('lend', 'title: x\n'))
    assert.throws(
      () => loadFlows(dir),
      (error: unknown) =>
        error instanceof ContractError &&
        error.message === `${path.join(dir, 'lend.md')}:1: the front matter must say "pilot: yes" or "pilot: no" once`,
    )
    writeFileSync(path.join(dir, 'lend.md'), flowFile('lend', 'pilot: no\n'))
    mkdirSync(path.join(dir, 'more'))
    writeFileSync(path.join(dir, 'more/lend.md'), flowFile('lend', 'pilot: yes\n'))
    assert.throws(
      () => loadFlows(dir),
      (error: unknown) =>
        error instanceof ContractError &&
        error.message === `${path.join(dir, 'more/lend.md')}:5: a second diagram names flow "lend"`,
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('G5: the web participants are those of the web row in layers.md', () => {
  const layers = readFileSync(path.join(architectureDir, 'layers.md'), 'utf8')
  const row = layers.split('\n').find((line) => line.startsWith('| `web/` |'))
  assert.equal(row, '| `web/` | HTTP adapter (`patronprofile` only) | `node:http` |')
  assert.deepEqual([...WEB_PARTICIPANTS], ['patronprofile'])
})

test('G5: the command line takes --logs once and each app once with a mode', () => {
  assert.deepEqual(parseFlowArgs(['--logs', 'out', '--app', 'node=full', '--app', 'dotnet=from-use-case']), {
    logs: 'out',
    apps: [{ app: 'node', mode: 'full' }, { app: 'dotnet', mode: 'from-use-case' }],
  })
  const usage = 'usage: node tools/verify/flows.ts --logs <dir> --app <app>=full|from-use-case [--app ...]'
  for (const args of [
    ['--app', 'node=full'],
    ['--logs', 'out'],
    ['--logs', 'out', '--app', 'node=partial'],
    ['--logs', 'out', '--app', 'node=full', '--app', 'node=from-use-case'],
    ['--logs', 'out', '--logs', 'other', '--app', 'node=full'],
    ['--logs', 'out', '--app'],
  ]) {
    assert.throws(() => parseFlowArgs(args), (error: unknown) => error instanceof Error && error.message === usage, args.join(' '))
  }
})

// Node's recorder declares its message in commons, since src may not import tools/ (G1: "import
// leaves src"). The type check (G7) holds the two equal: a key added, removed or retyped on either
// side makes this constant's type `false`, and assigning `true` to it fails.
type SameShape<A, B> = [A, keyof A] extends [B, keyof B]
  ? [B, keyof B] extends [A, keyof A] ? true : false
  : false
type NodeFlowMessage = Parameters<FlowRecorder['record']>[0]
const nodeMessageIsRecordWithoutFlowAndSeq: SameShape<NodeFlowMessage, Omit<FlowRecord, 'flow' | 'seq'>> = true

test("G5: the Node recorder's message is a flow record without flow and seq", () => {
  assert.equal(nodeMessageIsRecordWithoutFlowAndSeq, true)
})

cases.verifyInventory()
