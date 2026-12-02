// D10, D12, D41: all app recorders use the same flow grammar and comparison.
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { group } from '../checked.ts'
import { ContractError, FLOW_NAME, loadContracts, type SequenceContract } from '../contracts.ts'
import type { LibraryConfig } from './config.ts'

/** One recorded message: one line of a flow log (JSON Lines), with exactly these keys. */
export type FlowRecord = {
  flow: string
  /** The record's 1-based line in the log. */
  seq: number
  /** A participant name, or `actor` for a call from outside the app. */
  sender: string
  receiver: string
  /** `call` is a diagram `->>` (a command, a query, an HTTP request); `event` a `-->>` (one delivery). */
  kind: 'call' | 'event'
  name: string
  /** The event's id, shared by every delivery of one publication; null for a call. */
  publication: string | null
}

/**
 * `full` compares from the HTTP request on. `from-use-case` starts with the call from
 * the endpoint to its use case (D41).
 */
export type FlowMode = 'full' | 'from-use-case'

/** Where a recording parts from its diagram. */
export type FlowDifference = {
  flow: string
  /** The 1-based record at which the recording parts; one past the last when it stops early. */
  position: number
  expected: string
  recorded: string
}

export type DesignedFlow = { contract: SequenceContract; pilot: boolean }

/** One entry of an app's log directory; text is null for anything but a regular file. */
export type LogEntry = { name: string; text: string | null }

/** A flow log that is not exactly the documented format. Its message starts with "<file>:<line>: ". */
export class FlowLogError extends Error {
  constructor(file: string, line: number, message: string) {
    super(`${file}:${line}: ${message}`)
    this.name = 'FlowLogError'
  }
}

/** Every diagram `actor` is this one name: a recorder sees a call come from outside the app, not who sent it. */
const ACTOR = 'actor'
const RECORD_KEYS = ['flow', 'kind', 'name', 'publication', 'receiver', 'sender', 'seq']
const LOG_FILE = new RegExp(`^(${FLOW_NAME})\\.jsonl$`)
/** A call, or one publication: an event from one sender delivered to a set of receivers (D10). */
type Step = { kind: FlowRecord['kind']; sender: string; receivers: string[]; name: string }
type DiagramStep = Step & { lines: number[] }
type RecordedStep = Step & { position: number; publication: string | null }

function isText(value: unknown): value is string {
  return typeof value === 'string' && value !== ''
}

/** Read one flow log. It fails closed: any line that is not exactly one record is an error at that line. */
export function readFlowLog(text: string, file: string): FlowRecord[] {
  const lines = text.split('\n')
  // Each record ends with a newline, so the text after the last one is empty.
  if (lines[lines.length - 1] === '') lines.pop()
  const flow = path.basename(file, '.jsonl')
  return lines.map((line, index) => toRecord(line, index + 1, flow, file))
}

function toRecord(line: string, seq: number, flow: string, file: string): FlowRecord {
  const refuse = (why: string): FlowLogError => new FlowLogError(file, seq, why)
  let parsed: unknown
  try {
    parsed = JSON.parse(line)
  } catch {
    throw refuse('not a JSON object')
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw refuse('not a JSON object')
  // Parsed JSON: the keys and every value are checked below before a record is returned.
  const fields = parsed as Record<string, unknown>
  if (JSON.stringify(Object.keys(fields).sort()) !== JSON.stringify(RECORD_KEYS)) {
    throw refuse(`the keys must be exactly ${RECORD_KEYS.join(', ')}`)
  }
  const { sender, receiver, kind, name, publication } = fields
  if (fields['flow'] !== flow) throw refuse(`flow must be "${flow}", the log file's name`)
  // A record's seq is its line, so a lost or reordered line cannot go unseen.
  if (fields['seq'] !== seq) throw refuse(`seq must be ${seq}, the record's line`)
  if (!isText(sender) || !isText(receiver) || !isText(name)) {
    throw refuse('sender, receiver and name must be non-empty strings')
  }
  if (kind === 'call' && publication === null) {
    return { flow, seq, sender, receiver, kind: 'call', name, publication: null }
  }
  if (kind === 'event' && isText(publication)) {
    return { flow, seq, sender, receiver, kind: 'event', name, publication }
  }
  throw refuse('kind must be "call" with publication null, or "event" with the event id as publication')
}

/** The diagram as the steps a recording must show, in order, under one mode. */
function diagramSteps(contract: SequenceContract, mode: FlowMode, isWebParticipant: (name: string) => boolean): DiagramStep[] {
  const actors = new Set(contract.actors)
  const fromUseCase = mode === 'from-use-case'
  const steps: DiagramStep[] = []
  for (const message of contract.messages) {
    // D41: an app without the HTTP endpoint starts at the use case the endpoint would call.
    if (fromUseCase && actors.has(message.from) && isWebParticipant(message.to)) continue
    const kind = message.kind === 'command' ? 'call' : 'event'
    const callFromWeb = fromUseCase && kind === 'call' && isWebParticipant(message.from)
    const sender = actors.has(message.from) || callFromWeb ? ACTOR : message.from
    const receiver = actors.has(message.to) ? ACTOR : message.to
    const last = steps[steps.length - 1]
    // D12: consecutive same-sender, same-event lines are one publication until a receiver repeats.
    if (
      kind === 'event' && last !== undefined && last.kind === 'event' && last.sender === sender &&
      last.name === message.text && !last.receivers.includes(receiver)
    ) {
      last.receivers.push(receiver)
      last.lines.push(message.line)
      continue
    }
    steps.push({ kind, sender, receivers: [receiver], name: message.text, lines: [message.line] })
  }
  return steps
}

/** The recording as steps: consecutive deliveries of one publication (one event id) form one step. */
function recordedSteps(records: FlowRecord[]): RecordedStep[] {
  const steps: RecordedStep[] = []
  for (const record of records) {
    const last = steps[steps.length - 1]
    if (
      record.kind === 'event' && last !== undefined && last.publication === record.publication &&
      last.sender === record.sender && last.name === record.name
    ) {
      last.receivers.push(record.receiver)
      continue
    }
    steps.push({
      kind: record.kind,
      sender: record.sender,
      receivers: [record.receiver],
      name: record.name,
      position: record.seq,
      publication: record.publication,
    })
  }
  return steps
}

/** Receivers compare as a set (D10); a receiver delivered twice is a difference, not a duplicate. */
function sameStep(expected: Step, recorded: Step): boolean {
  return (
    expected.kind === recorded.kind &&
    expected.sender === recorded.sender &&
    expected.name === recorded.name &&
    JSON.stringify([...expected.receivers].sort()) === JSON.stringify([...recorded.receivers].sort())
  )
}

/** A step in the diagram's own notation. */
function describe(step: Step): string {
  const arrow = step.kind === 'call' ? '->>' : '-->>'
  return `${step.sender}${arrow}${step.receivers.join(', ')}: ${step.name}`
}

/** Every flow diagram below contractsDir, with its front matter's `pilot` flag. */
export function loadFlows(contractsDir: string): DesignedFlow[] {
  const flows: DesignedFlow[] = []
  const seen = new Set<string>()
  for (const contract of loadContracts(contractsDir)) {
    if (contract.kind !== 'sequence') continue
    // A log names its flow, so two diagrams with one name would leave it unclear which to compare.
    if (seen.has(contract.flow)) {
      throw new ContractError(contract.file, contract.line, `a second diagram names flow "${contract.flow}"`)
    }
    seen.add(contract.flow)
    flows.push({ contract, pilot: isPilot(readFileSync(contract.file, 'utf8'), contract.file) })
  }
  return flows
}

/** A flow file says `pilot: yes` or `pilot: no` once in its front matter; anything else fails. */
function isPilot(markdown: string, file: string): boolean {
  const lines = markdown.split('\n').map((line) => line.trimEnd())
  const end = lines.indexOf('---', 1)
  const pilot = lines[0] === '---' && end > 0
    ? lines.slice(1, end).filter((line) => line.startsWith('pilot:'))
    : []
  const [value] = pilot
  if (pilot.length !== 1 || (value !== 'pilot: yes' && value !== 'pilot: no')) {
    throw new ContractError(file, 1, 'the front matter must say "pilot: yes" or "pilot: no" once')
  }
  return value === 'pilot: yes'
}

export function flowChecks(isWebParticipant: (name: string) => boolean) {
  /** Compare one recording with its diagram; an empty list means they match. */
  function compareFlow(
    contract: SequenceContract,
    records: FlowRecord[],
    mode: FlowMode,
  ): FlowDifference[] {
    const expected = diagramSteps(contract, mode, isWebParticipant)
    const recorded = recordedSteps(records)
    for (let index = 0; index < Math.max(expected.length, recorded.length); index += 1) {
      const want = expected[index]
      const got = recorded[index]
      if (want !== undefined && got !== undefined && sameStep(want, got)) continue
      // Only the first difference: after it the two sequences no longer line up, so any later
      // difference would be an echo of this one.
      return [{
        flow: contract.flow,
        position: got?.position ?? records.length + 1,
        expected: want === undefined
          ? 'nothing'
          : `${describe(want)} (${want.lines.length > 1 ? 'lines' : 'line'} ${want.lines.join(', ')})`,
        recorded: got === undefined
          ? 'nothing'
          : got.publication === null ? describe(got) : `${describe(got)} (publication ${got.publication})`,
      }]
    }
    return []
  }

  /**
   * One app's logs against every diagram. entries is null when the app's log directory does not
   * exist, which fails: the app was named, so its tests were expected to write logs.
   */
  function checkAppFlows(
    designed: DesignedFlow[],
    app: string,
    mode: FlowMode,
    dir: string,
    entries: LogEntry[] | null,
  ): { lines: string[]; failed: boolean } {
    const lines: string[] = []
    const tested = new Set<string>()
    const byFlow = new Map(designed.map((flow) => [flow.contract.flow, flow.contract]))
    if (entries === null) lines.push(`FLOWS ${app}: ${dir} does not exist`)

    for (const entry of [...(entries ?? [])].sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const match = LOG_FILE.exec(entry.name)
      if (match === null || entry.text === null) {
        lines.push(`FLOWS ${app} ${entry.name}: not a flow log (a file named <flow-name>.jsonl)`)
        continue
      }
      const flow = group(match, 1)
      const contract = byFlow.get(flow)
      if (contract === undefined) {
        lines.push(`FLOWS ${app} ${flow}: no diagram names this flow`)
        continue
      }
      tested.add(flow)
      let records: FlowRecord[]
      try {
        records = readFlowLog(entry.text, path.join(dir, entry.name))
      } catch (error) {
        if (!(error instanceof FlowLogError)) throw error
        lines.push(`FLOWS ${app} ${flow}: ${error.message}`)
        continue
      }
      if (records.length === 0) {
        lines.push(`FLOWS ${app} ${flow}: the log records nothing`)
        continue
      }
      for (const difference of compareFlow(contract, records, mode)) {
        lines.push(
          `FLOWS ${app} ${flow}: record ${difference.position}: the diagram expects ` +
            `${difference.expected}, recorded ${difference.recorded}`,
        )
      }
    }

    // The pilot flows must be tested in every app; the others are counted until their phase.
    for (const flow of designed) {
      if (flow.pilot && !tested.has(flow.contract.flow)) {
        lines.push(`FLOWS ${app} ${flow.contract.flow}: a pilot flow has no log`)
      }
    }
    const failed = lines.length > 0
    lines.push(`design vs tests: ${app} flows ${tested.size}/${designed.length}`)
    return { lines, failed }
  }

  return { compareFlow, checkAppFlows }
}

/** Bind the reviewed participant IDs and diagram root. The caller still selects each app and mode. */
export function configuredFlows(config: LibraryConfig) {
  const webParticipants = new Set(config.flows.webParticipants)
  return {
    ...flowChecks(name => webParticipants.has(name)),
    loadRepositoryFlows: (repo: string) => loadFlows(path.join(repo, config.roots.contracts)),
  }
}
