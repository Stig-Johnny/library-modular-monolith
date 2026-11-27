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
}

export type OutboxEntry = {
  event: DomainEvent
  publisher: PublisherIdentity
}

export type OutboxStore = {
  append(row: OutboxEntry): OutboxRow
  due(now: number): OutboxRow[]
  markSent(eventId: string): void
  failed(eventId: string, handlerId: string, error: unknown, now: number): number
  deadLetter(eventId: string, handlerId: string, error: unknown): void
}

export type ReceiptStore = {
  has(eventId: string, handlerId: string): boolean
  record(eventId: string, handlerId: string): void
}

export type Transaction = <T>(work: () => T) => T

export type Clock = {
  now(): number
}
