import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { elementAt, group } from './checked.ts'

export type Edge = { from: string; to: string; line: number }
export type DatabaseNode = { id: string; label: string }

export type FlowchartContract = {
  kind: 'flowchart'
  name: string
  file: string
  line: number
  edges: Edge[]
  eventNodes: string[]
  databaseNodes: DatabaseNode[]
  applications?: { id: string; entry: string; line: number }[]
}

export type SequenceMessage = {
  from: string
  to: string
  kind: 'command' | 'event'
  text: string
  line: number
}

export type SequenceContract = {
  kind: 'sequence'
  name: string
  file: string
  line: number
  /** The flow's name: the diagram's third line, equal to its file's base name. */
  flow: string
  actors: string[]
  participants: string[]
  messages: SequenceMessage[]
}

export type Contract = FlowchartContract | SequenceContract

/** An error in a contract file. Its message starts with "<file>:<line>: ". */
export class ContractError extends Error {
  file: string
  line: number

  constructor(file: string, line: number, message: string) {
    super(`${file}:${line}: ${message}`)
    this.name = 'ContractError'
    this.file = file
    this.line = line
  }
}

const DIAGRAM_TYPES = new Set(['flowchart LR', 'flowchart TB', 'sequenceDiagram'])
const MARKER = /^%% contract: (\S+)$/
const ID = '[A-Za-z][A-Za-z0-9_]*'
const EVENT_LINE = new RegExp(`^(${ID}) --> (${ID})\\{\\{(${ID})\\}\\}$`)
const DATABASE_LINE = new RegExp(`^(${ID}) --> (${ID})\\[\\(([^)\\]]+)\\)\\]$`)
// Only the container contract uses rectangular app boxes. The second label line is its entry file.
const APP_BOX = /^([A-Za-z][A-Za-z0-9_-]*)\["[^"<>]+<br\/>([A-Za-z0-9_.\/-]+)"\]$/
const EDGE_LINE = new RegExp(`^(${ID}) --> (${ID})$`)
const DECLARATION_LINE = new RegExp(`^(actor|participant) (${ID})$`)
const FENCE = /^(`{3,}|~{3,})(.*)$/
const MESSAGE_LINE = new RegExp(`^(${ID})(->>|-->>)(${ID}):(?: (.*))?$`)
/** A flow's name: a flow diagram's file name, its third line and its log file's name (G5). */
export const FLOW_NAME = '[a-z][a-z0-9-]*'
const TEST_LINE = new RegExp(`^%% test: (${FLOW_NAME})$`)

/** Parse every contract block in one markdown document. */
export function extractContracts(markdown: string, file: string): Contract[] {
  const lines = markdown.split('\n')
  const contracts: Contract[] = []
  const seen = new Map<string, number>()
  let index = 0

  while (index < lines.length) {
    const fence = FENCE.exec(elementAt(lines, index).trimEnd())
    if (fence === null) {
      index += 1
      continue
    }

    const fenceChar = group(fence, 1).charAt(0)
    const fenceLength = group(fence, 1).length
    const info = group(fence, 2).trim()
    const isMermaid =
      fenceChar === '`' && fenceLength === 3 && info === 'mermaid'
    const fenceLine = index + 1

    let closing = index + 1
    while (closing < lines.length) {
      const candidate = FENCE.exec(elementAt(lines, closing).trim())
      if (
        candidate !== null &&
        group(candidate, 1).charAt(0) === fenceChar &&
        group(candidate, 1).length >= fenceLength &&
        group(candidate, 2).trim() === ''
      ) {
        break
      }
      closing += 1
    }

    if (!isMermaid) {
      index = closing + 1
      continue
    }

    if (closing >= lines.length) {
      throw new ContractError(file, fenceLine, 'unterminated mermaid block')
    }

    const content = lines.slice(index + 1, closing)
    const first = content[0]?.trim() ?? ''
    const second = content[1]?.trim() ?? ''
    const markerLine = fenceLine + 2

    index = closing + 1

    if (second === '%% example') {
      continue
    }
    if (!second.startsWith('%%') || !/contract/i.test(second)) {
      continue
    }

    if (!DIAGRAM_TYPES.has(first)) {
      throw new ContractError(
        file,
        fenceLine + 1,
        'unsupported diagram type for contract',
      )
    }

    const marker = MARKER.exec(second)
    if (marker === null) {
      throw new ContractError(file, markerLine, 'malformed contract marker')
    }

    const name = group(marker, 1)
    if (first !== 'sequenceDiagram' && name === 'flow') {
      throw new ContractError(
        file,
        markerLine,
        'flowchart contract must not be named "flow"',
      )
    }
    if (name !== 'flow') {
      if (seen.has(name)) {
        throw new ContractError(file, fenceLine, `duplicate contract name "${name}"`)
      }
      seen.set(name, fenceLine)
    }

    if (first === 'sequenceDiagram') {
      if (name !== 'flow') {
        throw new ContractError(
          file,
          markerLine,
          'sequence contract must be named "flow"',
        )
      }
      contracts.push(parseSequence(content, file, name, fenceLine))
    } else {
      contracts.push(parseFlowchart(content, file, name, fenceLine))
    }
  }

  return contracts
}

/** Read every *.md file below rootDir and parse its contracts. */
export function loadContracts(rootDir: string): Contract[] {
  const entries = readdirSync(rootDir, { recursive: true, encoding: 'utf8' })
  const files = entries.filter((entry) => entry.endsWith('.md')).sort()

  const contracts: Contract[] = []
  const seen = new Map<string, { file: string; line: number }>()

  for (const relativePath of files) {
    const file = path.join(rootDir, relativePath)
    for (const contract of extractContracts(readFileSync(file, 'utf8'), file)) {
      if (contract.name !== 'flow') {
        const previous = seen.get(contract.name)
        if (previous !== undefined) {
          throw new ContractError(
            contract.file,
            contract.line,
            `duplicate contract name "${contract.name}" ` +
              `(already declared in ${previous.file}:${previous.line})`,
          )
        }
        seen.set(contract.name, { file: contract.file, line: contract.line })
      }
      contracts.push(contract)
    }
  }

  return contracts
}

/** Find exactly one contract by kind and name, optionally restricted to one file. */
export function requireContract(
  contracts: Contract[],
  kind: 'flowchart' | 'sequence',
  name: string,
  file?: string,
): Contract {
  const matches = contracts.filter(
    (contract) =>
      contract.kind === kind &&
      contract.name === name &&
      (file === undefined || contract.file === file),
  )
  if (matches.length !== 1) {
    const suffix = file === undefined ? '' : ` in ${file}`
    throw new Error(`missing contract ${name}${suffix}`)
  }
  return elementAt(matches, 0)
}

function parseFlowchart(
  content: string[],
  file: string,
  name: string,
  fenceLine: number,
): FlowchartContract {
  const edges: Edge[] = []
  const eventNodes: string[] = []
  const databaseNodes: DatabaseNode[] = []
  const applications: FlowchartContract['applications'] = name === 'containers' ? [] : undefined
  const seenEvents = new Set<string>()
  const seenDatabases = new Set<string>()

  for (let index = 2; index < content.length; index += 1) {
    const text = elementAt(content, index).trim()
    const line = fenceLine + 1 + index
    if (text === '' || text.startsWith('%%')) {
      continue
    }

    if (applications) {
      const app = APP_BOX.exec(text)
      if (app) {
        applications.push({ id: group(app, 1), entry: group(app, 2), line })
        continue
      }
    }
    const event = EVENT_LINE.exec(text)
    if (event !== null) {
      const from = group(event, 1)
      const id = group(event, 2)
      const label = group(event, 3)
      if (id !== label) {
        throw new ContractError(
          file,
          line,
          `event node id and label differ: "${id}" vs "${label}"`,
        )
      }
      edges.push({ from, to: id, line })
      if (!seenEvents.has(id)) {
        seenEvents.add(id)
        eventNodes.push(id)
      }
      continue
    }

    const database = DATABASE_LINE.exec(text)
    if (database !== null) {
      const from = group(database, 1)
      const id = group(database, 2)
      const label = group(database, 3)
      edges.push({ from, to: id, line })
      if (!seenDatabases.has(id)) {
        seenDatabases.add(id)
        databaseNodes.push({ id, label })
      }
      continue
    }

    const edge = EDGE_LINE.exec(text)
    if (edge !== null) {
      edges.push({ from: group(edge, 1), to: group(edge, 2), line })
      continue
    }

    throw new ContractError(file, line, `unsupported line: ${text}`)
  }

  return {
    kind: 'flowchart',
    name,
    file,
    line: fenceLine,
    edges,
    eventNodes,
    databaseNodes,
    ...(applications ? { applications } : {}),
  }
}

function parseSequence(
  content: string[],
  file: string,
  name: string,
  fenceLine: number,
): SequenceContract {
  // A diagram names a flow, not a test file: each app maps the name to its own test convention
  // (docs/verification/README.md, G5).
  const testIndex = 2
  const testLine = fenceLine + 1 + testIndex
  const testText = content[testIndex]?.trim() ?? ''
  const expected = path.basename(file, '.md')
  const testMatch = TEST_LINE.exec(testText)
  if (testMatch === null || group(testMatch, 1) !== expected) {
    throw new ContractError(
      file,
      testLine,
      `third line must be "%% test: <flow-name>", the file's name (${expected})`,
    )
  }
  const flow = group(testMatch, 1)

  const actors: string[] = []
  const participants: string[] = []
  const declared = new Set<string>()
  const pending: SequenceMessage[] = []

  for (let index = testIndex + 1; index < content.length; index += 1) {
    const text = elementAt(content, index).trim()
    const line = fenceLine + 1 + index
    if (text === '' || text.startsWith('%%')) {
      continue
    }

    const declaration = DECLARATION_LINE.exec(text)
    if (declaration !== null) {
      const declarationKind = group(declaration, 1)
      const declaredName = group(declaration, 2)
      if (declared.has(declaredName)) {
        throw new ContractError(
          file,
          line,
          `duplicate actor or participant name: "${declaredName}"`,
        )
      }
      declared.add(declaredName)
      if (declarationKind === 'actor') {
        actors.push(declaredName)
      } else {
        participants.push(declaredName)
      }
      continue
    }

    const message = MESSAGE_LINE.exec(text)
    if (message !== null) {
      const textPart = (message[4] ?? '').trim()
      if (textPart === '') {
        throw new ContractError(file, line, 'message text must not be empty')
      }
      pending.push({
        from: group(message, 1),
        to: group(message, 3),
        kind: group(message, 2) === '->>' ? 'command' : 'event',
        text: textPart,
        line,
      })
      continue
    }

    throw new ContractError(file, line, `unsupported line: ${text}`)
  }

  for (const message of pending) {
    if (!declared.has(message.from)) {
      throw new ContractError(
        file,
        message.line,
        `undeclared participant "${message.from}" in message`,
      )
    }
    if (!declared.has(message.to)) {
      throw new ContractError(
        file,
        message.line,
        `undeclared participant "${message.to}" in message`,
      )
    }
  }

  return {
    kind: 'sequence',
    name,
    file,
    line: fenceLine,
    flow,
    actors,
    participants,
    messages: pending,
  }
}
