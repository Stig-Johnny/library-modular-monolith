import type {
  Clock,
  DomainEvent,
  OutboxEntry,
  OutboxRow,
  OutboxStore,
  PublisherIdentity,
  ReceiptStore,
  Transaction,
} from '../../src/commons/index.ts'

type StoredRow = {
  seq: number
  event: DomainEvent
  publisher: PublisherIdentity
  sent: boolean
  attempts: Map<string, number>
  nextAt: Map<string, number>
  dead: Set<string>
}

type RowSnapshot = {
  seq: number
  event: DomainEvent
  publisher: PublisherIdentity
  sent: boolean
  attempts: Array<[string, number]>
  nextAt: Array<[string, number]>
  dead: string[]
}

type OutboxSnapshot = {
  rows: RowSnapshot[]
  nextSeq: number
  held: string[]
}

function holdKey(module: string, aggregateId: string): string {
  return module + '|' + aggregateId
}

function findByEvent(rows: StoredRow[], eventId: string): StoredRow {
  const row = rows.find((candidate) => candidate.event.eventId === eventId)
  if (row === undefined) throw new Error(`unknown event: ${eventId}`)
  return row
}

export class MemoryOutbox implements OutboxStore {
  private rows: StoredRow[] = []
  private nextSeq = 1
  private held = new Set<string>()

  append(entry: OutboxEntry): OutboxRow {
    const row: StoredRow = {
      seq: this.nextSeq,
      event: entry.event,
      publisher: entry.publisher,
      sent: false,
      attempts: new Map(),
      nextAt: new Map(),
      dead: new Set(),
    }
    this.nextSeq += 1
    this.rows.push(row)
    return this.publicRow(row)
  }

  due(now: number): OutboxRow[] {
    // Review fix: a row waiting for its retry blocks the later rows of its publishing aggregate.
    const blocked = new Set<string>()
    return this.rows
      .filter((row) => {
        if (row.sent || row.dead.size > 0) return false
        const key = holdKey(row.publisher.module, row.event.aggregateId)
        if (this.held.has(key) || blocked.has(key)) return false
        if (this.nextDue(row) > now) {
          blocked.add(key)
          return false
        }
        return true
      })
      .map((row) => this.publicRow(row))
  }

  markSent(eventId: string): void {
    const row = this.rows.find((candidate) => candidate.event.eventId === eventId)
    if (row !== undefined) row.sent = true
  }

  failed(eventId: string, handlerId: string, error: unknown, now: number): number {
    void error
    const row = findByEvent(this.rows, eventId)
    const count = (row.attempts.get(handlerId) ?? 0) + 1
    row.attempts.set(handlerId, count)
    row.nextAt.set(handlerId, now + 2 ** (count - 1) * 100)
    return count
  }

  deadLetter(eventId: string, handlerId: string, error: unknown): void {
    void error
    const row = findByEvent(this.rows, eventId)
    row.dead.add(handlerId)
    this.held.add(holdKey(row.publisher.module, row.event.aggregateId))
  }

  stored(): OutboxRow[] {
    return this.rows.map((row) => this.publicRow(row))
  }

  isSent(eventId: string): boolean {
    return findByEvent(this.rows, eventId).sent
  }

  attempts(eventId: string, handlerId: string): number {
    return findByEvent(this.rows, eventId).attempts.get(handlerId) ?? 0
  }

  nextAttempt(eventId: string, handlerId: string): number | undefined {
    return findByEvent(this.rows, eventId).nextAt.get(handlerId)
  }

  isDeadLettered(eventId: string, handlerId: string): boolean {
    return findByEvent(this.rows, eventId).dead.has(handlerId)
  }

  isAggregateHeld(module: string, aggregateId: string): boolean {
    return this.held.has(holdKey(module, aggregateId))
  }

  snapshot(): OutboxSnapshot {
    return {
      rows: this.rows.map((row) => ({
        seq: row.seq,
        event: row.event,
        publisher: row.publisher,
        sent: row.sent,
        attempts: [...row.attempts],
        nextAt: [...row.nextAt],
        dead: [...row.dead],
      })),
      nextSeq: this.nextSeq,
      held: [...this.held],
    }
  }

  restore(state: unknown): void {
    const snapshot = state as OutboxSnapshot
    this.rows = snapshot.rows.map((row) => ({
      seq: row.seq,
      event: row.event,
      publisher: row.publisher,
      sent: row.sent,
      attempts: new Map(row.attempts),
      nextAt: new Map(row.nextAt),
      dead: new Set(row.dead),
    }))
    this.nextSeq = snapshot.nextSeq
    this.held = new Set(snapshot.held)
  }

  private publicRow(row: StoredRow): OutboxRow {
    return { seq: row.seq, event: row.event, publisher: row.publisher }
  }

  private nextDue(row: StoredRow): number {
    let next = 0
    for (const [handlerId, at] of row.nextAt) {
      if (row.dead.has(handlerId)) continue
      if (at > next) next = at
    }
    return next
  }
}

function receiptKey(eventId: string, handlerId: string): string {
  return eventId + '|' + handlerId
}

export class MemoryReceiptStore implements ReceiptStore {
  private recorded = new Set<string>()

  has(eventId: string, handlerId: string): boolean {
    return this.recorded.has(receiptKey(eventId, handlerId))
  }

  record(eventId: string, handlerId: string): void {
    this.recorded.add(receiptKey(eventId, handlerId))
  }

  size(): number {
    return this.recorded.size
  }

  snapshot(): string[] {
    return [...this.recorded]
  }

  restore(state: unknown): void {
    this.recorded = new Set(state as string[])
  }
}

export type SnapshotStore = {
  snapshot(): unknown
  restore(state: unknown): void
}

export function createTransaction(...stores: SnapshotStore[]): Transaction {
  return <T>(work: () => T): T => {
    const snapshots = stores.map((store) => store.snapshot())
    try {
      return work()
    } catch (error) {
      for (let index = 0; index < stores.length; index += 1) {
        stores[index].restore(snapshots[index])
      }
      throw error
    }
  }
}

export type MemoryModule = {
  outbox: MemoryOutbox
  receipts: MemoryReceiptStore
  transaction: Transaction
}

export function createMemoryModule(): MemoryModule {
  const outbox = new MemoryOutbox()
  const receipts = new MemoryReceiptStore()
  return { outbox, receipts, transaction: createTransaction(outbox, receipts) }
}

export class FakeClock implements Clock {
  private current: number

  constructor(start = 0) {
    this.current = start
  }

  now(): number {
    return this.current
  }

  advance(milliseconds: number): void {
    this.current += milliseconds
  }
}
