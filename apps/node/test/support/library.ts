// The whole application for flow tests: both modules wired by src/main.ts, in memory, with a
// fake clock, predictable ids and a flow log directory of its own.
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { bookIdOf, type BookId } from '../../src/catalogue/index.ts'
import { patronIdOf, type PatronId } from '../../src/lending/patron/index.ts'
import { createLibrary, type Library } from '../../src/main.ts'
import { compareFlow, loadFlows, readFlowLog, type FlowDifference } from '../../../../tools/verify/flows.ts'
import { FakeClock } from './memory.ts'

export const DAY = 86_400_000
const TITLE = { title: 'Domain-Driven Design', author: 'Eric Evans' }
const architectureDir = path.resolve(import.meta.dirname, '../../../../docs/architecture')

type Copy = { isbn: string; bookType: string; libraryBranchId: string }

/**
 * Where the flow tests' logs go (J07-5, D45): one directory the runner and CI compare with the
 * diagrams after all tests (`tools/verify/flows.ts --logs <it>`). The app writes `node/<flow>.jsonl`
 * there through main.ts; no test writes a file (G8 rule 5).
 */
const SHARED_FLOW_LOGS = path.join(tmpdir(), 'library-flow-logs')

/**
 * The app for one test. A flow test passes `{ sharedFlowLogs: true }` so its log is kept for the
 * compare step; every other test gets a fresh directory of its own, removed on close, so no test can
 * read another test's log and no stray recording reaches the compare step.
 */
export function openTestLibrary(options: { sharedFlowLogs?: boolean; fileBackedLending?: boolean } = {}): {
  library: Library
  clock: FakeClock
  flowLogDir: string
} {
  const clock = new FakeClock(1_000_000)
  let next = 0
  const ids = {
    next(): string {
      next += 1
      return `id-${next}`
    },
  }
  const flowLogDir = options.sharedFlowLogs ? SHARED_FLOW_LOGS : mkdtempSync(path.join(tmpdir(), 'flow-log-'))
  const opened = createLibrary({
    catalogueDatabase: ':memory:',
    lendingDatabase: options.fileBackedLending ? path.join(flowLogDir, 'lending.db') : ':memory:',
    clock,
    ids,
    flowLog: { dir: flowLogDir },
  })
  const library: Library = {
    ...opened,
    close() {
      opened.close()
      if (!options.sharedFlowLogs) rmSync(flowLogDir, { recursive: true, force: true })
    },
  }
  return { library, clock, flowLogDir }
}

/** AddBook: catalogue a book, the setup before a copy of it can be added. */
export function addBook(library: Library, isbn: string): void {
  const book = library.catalogue.addBook({ isbn, ...TITLE })
  assert.ok(book.ok)
}

/** AddBookInstance: add one copy of a catalogued book; returns the copy's id. */
export function addInstance(library: Library, copy: Copy): BookId {
  const instance = library.catalogue.addBookInstance(copy)
  assert.ok(instance.ok)
  return instance.value.id
}

/** Catalogue a book and one copy of it; returns the copy's id. */
export function addCopy(library: Library, copy: Copy): BookId {
  addBook(library, copy.isbn)
  return addInstance(library, copy)
}

/** Where recordFlow writes a flow's Node log (docs/verification/README.md, G5). */
export function flowLogFile(flowLogDir: string, flow: string): string {
  return path.join(flowLogDir, 'node', `${flow}.jsonl`)
}

/** The flow's Node log, as the recorder wrote it, against its diagram in mode full (D45: inline). */
export function flowDifferences(flowLogDir: string, flow: string): FlowDifference[] {
  const file = flowLogFile(flowLogDir, flow)
  const designed = loadFlows(architectureDir).find((candidate) => candidate.contract.flow === flow)
  assert.ok(designed, `no diagram names flow ${flow}`)
  return compareFlow(designed.contract, readFlowLog(readFileSync(file, 'utf8'), file), 'full')
}

export function bookId(input: string): BookId {
  const parsed = bookIdOf(input)
  assert.ok(parsed.ok)
  return parsed.value
}

export function patronId(input: string): PatronId {
  const parsed = patronIdOf(input)
  assert.ok(parsed.ok)
  return parsed.value
}
