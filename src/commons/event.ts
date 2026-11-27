import { MalformedEvent } from './errors.ts'
import type { Result, ValidationError } from './result.ts'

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

export type IdGenerator = {
  next(): string
}

export type Publisher = (event: DomainEvent) => void

export function newEvent(input: {
  type: string
  aggregateId: string
  payload: Readonly<Record<string, unknown>>
  eventId: string
  occurredAt: number
  correlationId: string
  causationId: string | null
}): DomainEvent {
  return {
    eventId: input.eventId,
    type: input.type,
    schemaVersion: 1,
    occurredAt: input.occurredAt,
    aggregateId: input.aggregateId,
    causationId: input.causationId,
    correlationId: input.correlationId,
    payload: input.payload,
  }
}

export function nullableIntegerField(
  event: DomainEvent,
  field: string,
): number | null {
  const value = event.payload[field]
  if (value === null) return null
  if (typeof value === 'number' && Number.isSafeInteger(value)) return value
  throw new MalformedEvent(
    event.type,
    event.eventId,
    field,
    `${field} must be a number or null`,
  )
}

export function eventField<T>(
  event: DomainEvent,
  field: string,
  parse: (text: string) => Result<T, ValidationError>,
): T {
  const value = event.payload[field]
  if (typeof value !== 'string') {
    throw new MalformedEvent(
      event.type,
      event.eventId,
      field,
      `${field} must be a string`,
    )
  }
  const parsed = parse(value)
  if (!parsed.ok) {
    throw new MalformedEvent(
      event.type,
      event.eventId,
      field,
      parsed.error.message,
    )
  }
  return parsed.value
}
