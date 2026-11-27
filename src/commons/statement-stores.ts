import { DuplicateReceiptError, NestedTransactionError } from './errors.ts'
import type {
  DomainEvent,
  OutboxEntry,
  OutboxRow,
  OutboxStore,
  PublisherIdentity,
  ReceiptStore,
  Transaction,
} from './event.ts'
import type { Row, Statement, TransactionControls } from './statement.ts'

export function isConstraintError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false
  // node:sqlite errors are plain Errors with these two extra fields; 19 is SQLITE_CONSTRAINT.
  const candidate = error as { code?: unknown; errcode?: unknown }
  if (candidate.code !== 'ERR_SQLITE_ERROR') return false
  if (typeof candidate.errcode !== 'number') return false
  return (candidate.errcode & 255) === 19
}

type OutboxStatements = {
  insert: Statement
  unsent: Statement
  byEventId: Statement
  markSent: Statement
  setDelivery: Statement
}

type ReceiptStatements = {
  has: Statement
  insert: Statement
}

type StoredOutboxRow = {
  seq: number
  event: DomainEvent
  publisher: PublisherIdentity
  attempts: Readonly<Record<string, number>>
  next: Readonly<Record<string, number>>
  dead: Readonly<Record<string, string>>
}

type OutboxState = {
  seq: number
  event: DomainEvent
  publisher: PublisherIdentity
  attempts: Record<string, number>
  next: Record<string, number>
  dead: Record<string, string>
}

function readString(row: Row, column: string): string {
  const value = row[column]
  if (typeof value !== 'string') throw new Error(`column is not text: ${column}`)
  return value
}

function readNumber(row: Row, column: string): number {
  const value = row[column]
  if (typeof value === 'number') return value
  if (typeof value === 'bigint') return Number(value)
  throw new Error(`column is not numeric: ${column}`)
}

function readRecord<T>(row: Row, column: string): Record<string, T> {
  const parsed: unknown = JSON.parse(readString(row, column))
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error(`column is not an object: ${column}`)
  }
  // JSON.parse returned a non-array object whose fields carry the stored values.
  return parsed as Record<string, T>
}

function stateFromRow(row: Row): OutboxState {
  return {
    seq: readNumber(row, 'seq'),
    // The outbox stores a DomainEvent document written by append().
    event: JSON.parse(readString(row, 'event_json')) as DomainEvent,
    publisher: {
      module: readString(row, 'publisher_module'),
      component: readString(row, 'publisher_component'),
    },
    attempts: readRecord<number>(row, 'attempts_json'),
    next: readRecord<number>(row, 'next_json'),
    dead: readRecord<string>(row, 'dead_json'),
  }
}

function publicRow(source: {
  seq: number
  event: DomainEvent
  publisher: PublisherIdentity
  attempts: Readonly<Record<string, number>>
}): OutboxRow {
  return {
    seq: source.seq,
    event: {
      ...source.event,
      payload: { ...source.event.payload },
    },
    publisher: { ...source.publisher },
    attempts: { ...source.attempts },
  }
}

function holdKey(module: string, aggregateId: string): string {
  return module + '|' + aggregateId
}

function latestNext(row: StoredOutboxRow): number {
  let latest = 0
  for (const handlerId of Object.keys(row.next)) {
    if (Object.hasOwn(row.dead, handlerId)) continue
    const at = row.next[handlerId]
    if (at !== undefined && at > latest) latest = at
  }
  return latest
}

function selectDue(rows: readonly StoredOutboxRow[], now: number): OutboxRow[] {
  const held = new Set<string>()
  for (const row of rows) {
    if (Object.keys(row.dead).length > 0) {
      held.add(holdKey(row.publisher.module, row.event.aggregateId))
    }
  }

  const blocked = new Set<string>()
  const ordered = [...rows].sort((left, right) => left.seq - right.seq)
  const due: OutboxRow[] = []

  for (const row of ordered) {
    const key = holdKey(row.publisher.module, row.event.aggregateId)
    if (held.has(key)) continue
    if (blocked.has(key)) continue
    if (latestNext(row) > now) {
      blocked.add(key)
      continue
    }
    due.push(publicRow(row))
  }

  return due
}

export function createStatementOutbox(
  statements: OutboxStatements,
  isConstraintError: (error: unknown) => boolean,
): OutboxStore {
  function find(eventId: string): OutboxState {
    const row = statements.byEventId.get(eventId)
    if (row === undefined) throw new Error(`unknown event: ${eventId}`)
    return stateFromRow(row)
  }

  return {
    append(entry: OutboxEntry): OutboxRow {
      try {
        statements.insert.run(
          entry.event.eventId,
          entry.event.aggregateId,
          entry.publisher.module,
          entry.publisher.component,
          JSON.stringify(entry.event),
        )
      } catch (error) {
        if (isConstraintError(error)) {
          throw new Error(`duplicate event: ${entry.event.eventId}`)
        }
        throw error
      }
      return publicRow(find(entry.event.eventId))
    },

    due(now: number): OutboxRow[] {
      const rows = statements.unsent.all().map(stateFromRow)
      return selectDue(rows, now)
    },

    markSent(eventId: string): void {
      find(eventId)
      statements.markSent.run(eventId)
    },

    failed(
      eventId: string,
      handlerId: string,
      error: unknown,
      attempt: number,
      nextAttemptAt: number,
    ): void {
      void error
      const row = find(eventId)
      row.attempts[handlerId] = attempt
      row.next[handlerId] = nextAttemptAt
      statements.setDelivery.run(
        JSON.stringify(row.attempts),
        JSON.stringify(row.next),
        JSON.stringify(row.dead),
        eventId,
      )
    },

    deadLetter(
      eventId: string,
      handlerId: string,
      error: unknown,
      attempt: number,
    ): void {
      const row = find(eventId)
      row.attempts[handlerId] = attempt
      row.dead[handlerId] = error instanceof Error ? error.message : String(error)
      statements.setDelivery.run(
        JSON.stringify(row.attempts),
        JSON.stringify(row.next),
        JSON.stringify(row.dead),
        eventId,
      )
    },
  }
}

export function createStatementReceiptStore(
  statements: ReceiptStatements,
  isConstraintError: (error: unknown) => boolean,
): ReceiptStore {
  return {
    has(eventId: string, handlerId: string): boolean {
      return statements.has.get(eventId, handlerId) !== undefined
    },

    record(eventId: string, handlerId: string): void {
      try {
        statements.insert.run(eventId, handlerId)
      } catch (error) {
        if (isConstraintError(error)) {
          throw new DuplicateReceiptError(eventId, handlerId)
        }
        throw error
      }
    },
  }
}

export function createRefusingReceiptStore(module: string): ReceiptStore {
  const message = `module ${module} handles no events`
  return {
    has(): boolean {
      throw new Error(message)
    },
    record(): void {
      throw new Error(message)
    },
  }
}

export function createControlledTransaction(controls: TransactionControls): Transaction {
  let running = false
  return <T>(work: () => T): T => {
    if (running) throw new NestedTransactionError()
    running = true
    try {
      controls.begin()
      try {
        const value = work()
        // Second security review: work must be synchronous (a promise would commit before its
        // effects), and must not have ended the transaction itself (INSERT OR ROLLBACK).
        if (
          value !== null &&
          (typeof value === 'object' || typeof value === 'function') &&
          // Only objects/functions reach here, so a possible then can be read.
          typeof (value as { then?: unknown }).then === 'function'
        ) {
          throw new Error('transaction work must be synchronous')
        }
        if (!controls.isActive()) throw new Error('transaction ended inside its work')
        controls.commit()
        return value
      } catch (error) {
        // A rollback is attempted only while a transaction is open, so its own failure cannot
        // hide the original error.
        if (controls.isActive()) controls.rollback()
        throw error
      }
    } finally {
      running = false
    }
  }
}
