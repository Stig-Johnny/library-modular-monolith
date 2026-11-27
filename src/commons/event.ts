export type DomainEvent = {
  eventId: string
  type: string
  schemaVersion: number
  occurredAt: number
  aggregateId: string
  causationId: string | null
  correlationId: string
  payload: Readonly<Record<string, unknown>>
}

export type Manifest = {
  readonly publishes: Readonly<Record<string, readonly string[]>>
  readonly handles: Readonly<Record<string, readonly string[]>>
}

export type PublisherIdentity = {
  module: string
  component: string
}

export type OutboxRow = {
  seq: number
  event: DomainEvent
  publisher: PublisherIdentity
  attempts: Readonly<Record<string, number>>
}

export type OutboxEntry = {
  event: DomainEvent
  publisher: PublisherIdentity
}

export type OutboxStore = {
  append(row: OutboxEntry): OutboxRow
  due(now: number): OutboxRow[]
  markSent(eventId: string): void
  failed(
    eventId: string,
    handlerId: string,
    error: unknown,
    attempt: number,
    nextAttemptAt: number,
  ): void
  deadLetter(eventId: string, handlerId: string, error: unknown, attempt: number): void
}

export type ReceiptStore = {
  has(eventId: string, handlerId: string): boolean
  record(eventId: string, handlerId: string): void
}

export type Transaction = <T>(work: () => T) => T

export type ModulePorts = {
  manifest: Manifest
  outbox: OutboxStore
  receipts: ReceiptStore
  transaction: Transaction
}

export type Clock = {
  now(): number
}
