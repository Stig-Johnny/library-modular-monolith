export class DuplicateReceiptError extends Error {
  readonly eventId: string
  readonly handlerId: string

  constructor(eventId: string, handlerId: string) {
    super(`receipt exists: ${eventId} ${handlerId}`)
    this.name = 'DuplicateReceiptError'
    this.eventId = eventId
    this.handlerId = handlerId
  }
}

export class NestedTransactionError extends Error {
  constructor() {
    super('transaction is already running')
    this.name = 'NestedTransactionError'
  }
}

export class AggregateRootIsStale extends Error {
  readonly aggregateType: string
  readonly aggregateId: string

  constructor(aggregateType: string, aggregateId: string) {
    super(`aggregate is stale: ${aggregateType} ${aggregateId}`)
    this.name = 'AggregateRootIsStale'
    this.aggregateType = aggregateType
    this.aggregateId = aggregateId
  }
}

export class MalformedEvent extends Error {
  readonly eventType: string
  readonly eventId: string
  readonly field: string

  constructor(eventType: string, eventId: string, field: string, reason: string) {
    super(`malformed ${eventType} ${eventId}: ${reason}`)
    this.name = 'MalformedEvent'
    this.eventType = eventType
    this.eventId = eventId
    this.field = field
  }
}
