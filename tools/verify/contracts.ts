import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

export type Edge = { from: string; to: string }
export type DatabaseNode = { id: string; label: string }

export type FlowchartContract = {
  kind: 'flowchart'
  name: string
  file: string
  line: number
  edges: Edge[]
  eventNodes: string[]
  databaseNodes: DatabaseNode[]
}

export type SequenceMessage = {
  from: string
  to: string
  kind: 'command' | 'event'
  text: string
}

export type SequenceContract = {
  kind: 'sequence'
  name: string
  file: string
  line: number
  test: string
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
const EDGE_LINE = new RegExp(`^(${ID}) --> (${ID})$`)
const DECLARATION_LINE = new RegExp(`^(actor|participant) (${ID})$`)
const MESSAGE_LINE = new RegExp(`^(${ID})(->>|-->>)(${ID}): (.*)$`)

/** Parse every contract block in one markdown document. */
export function extractContracts(markdown: string, file: string): Contract[] {
  const lines = markdown.split('\n')
  const contracts: Contract[] = []
  const seen = new Map<string, number>()
  let index = 0

  while (index < lines.length) {
    if (lines[index].trimEnd() !== '```mermaid') {
      index += 1
      continue
    }

    const fenceLine = index + 1
    let closing = index + 1
    while (closing < lines.length && lines[closing].trim() !== '```') {
      closing += 1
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
    if (!second.startsWith('%%') || !second.includes('contract')) {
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

    const name = marker[1]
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

function parseFlowchart(
  content: string[],
  file: string,
  name: string,
  fenceLine: number,
): FlowchartContract {
  const edges: Edge[] = []
  const eventNodes: string[] = []
  const databaseNodes: DatabaseNode[] = []
  const seenEvents = new Set<string>()
  const seenDatabases = new Set<string>()

  for (let index = 2; index < content.length; index += 1) {
    const text = content[index].trim()
    const line = fenceLine + 1 + index
    if (text === '' || text.startsWith('%%')) {
      continue
    }

    const event = EVENT_LINE.exec(text)
    if (event !== null) {
      const from = event[1]
      const id = event[2]
      const label = event[3]
      if (id !== label) {
        throw new ContractError(
          file,
          line,
          `event node id and label differ: "${id}" vs "${label}"`,
        )
      }
      edges.push({ from, to: id })
      if (!seenEvents.has(id)) {
        seenEvents.add(id)
        eventNodes.push(id)
      }
      continue
    }

    const database = DATABASE_LINE.exec(text)
    if (database !== null) {
      const from = database[1]
      const id = database[2]
      const label = database[3]
      edges.push({ from, to: id })
      if (!seenDatabases.has(id)) {
        seenDatabases.add(id)
        databaseNodes.push({ id, label })
      }
      continue
    }

    const edge = EDGE_LINE.exec(text)
    if (edge !== null) {
      edges.push({ from: edge[1], to: edge[2] })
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
  }
}

function parseSequence(
  content: string[],
  file: string,
  name: string,
  fenceLine: number,
): SequenceContract {
  const testIndex = 2
  const testLine = fenceLine + 1 + testIndex
  const testText = content[testIndex]?.trim() ?? ''
  const testMatch = /^%% test: (\S+)$/.exec(testText)
  if (
    testMatch === null ||
    !testMatch[1].endsWith('.test.ts') ||
    testMatch[1].startsWith('/')
  ) {
    throw new ContractError(
      file,
      testLine,
      'third line must be "%% test: <relative path ending in .test.ts>"',
    )
  }
  const test = testMatch[1]

  const actors: string[] = []
  const participants: string[] = []
  const declared = new Set<string>()
  const pending: { message: SequenceMessage; line: number }[] = []

  for (let index = testIndex + 1; index < content.length; index += 1) {
    const text = content[index].trim()
    const line = fenceLine + 1 + index
    if (text === '' || text.startsWith('%%')) {
      continue
    }

    const declaration = DECLARATION_LINE.exec(text)
    if (declaration !== null) {
      const declarationKind = declaration[1]
      const declaredName = declaration[2]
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
      const textPart = message[4].trim()
      if (textPart === '') {
        throw new ContractError(file, line, 'message text must not be empty')
      }
      pending.push({
        line,
        message: {
          from: message[1],
          to: message[3],
          kind: message[2] === '->>' ? 'command' : 'event',
          text: textPart,
        },
      })
      continue
    }

    throw new ContractError(file, line, `unsupported line: ${text}`)
  }

  for (const { message, line } of pending) {
    if (!declared.has(message.from)) {
      throw new ContractError(
        file,
        line,
        `undeclared participant "${message.from}" in message`,
      )
    }
    if (!declared.has(message.to)) {
      throw new ContractError(
        file,
        line,
        `undeclared participant "${message.to}" in message`,
      )
    }
  }

  return {
    kind: 'sequence',
    name,
    file,
    line: fenceLine,
    test,
    actors,
    participants,
    messages: pending.map((entry) => entry.message),
  }
}
