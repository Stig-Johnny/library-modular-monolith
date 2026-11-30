import type { Bus } from './bus.ts'
import { DuplicateReceiptError } from './errors.ts'
import type { Clock, OutboxRow } from './event.ts'
import { noFlowRecorder, type FlowRecorder } from './flow-recorder.ts'

type DispatcherOptions = {
  bus: Bus
  clock: Clock
  maxAttempts: number
  recorder?: FlowRecorder
}

export type Dispatcher = {
  dispatchOnce(): number
}

export function createDispatcher({
  bus,
  clock,
  maxAttempts,
  recorder = noFlowRecorder,
}: DispatcherOptions): Dispatcher {
  if (!bus.isSealed()) throw new Error('bus is not sealed')

  return {
    dispatchOnce(): number {
      const startedAt = clock.now()
      const modules = bus.moduleNames()
      const due = new Map<string, OutboxRow[]>()
      for (const module of modules) {
        due.set(module, bus.ports(module).outbox.due(startedAt))
      }

      const held = new Set<string>()
      let runs = 0

      for (const module of modules) {
        const outbox = bus.ports(module).outbox
        const rows = due.get(module) ?? []

        for (const row of rows) {
          const holdKey = row.publisher.module + '|' + row.event.aggregateId
          if (held.has(holdKey)) continue

          const handlers = bus.handlersFor(row.event.type)
          if (handlers.length === 0) {
            outbox.markSent(row.event.eventId)
            continue
          }

          let deadLettered = false

          for (const handler of handlers) {
            const ports = bus.ports(handler.module)
            const receiptStore = ports.receipts
            const transaction = ports.transaction

            try {
              transaction(() => {
                if (receiptStore.has(row.event.eventId, handler.handlerId)) return
                runs += 1
                // G5: recorded before the handler runs, so a call the handler makes is logged after
                // the delivery that caused it; a retried delivery is logged again (evidence, not noise).
                recorder.record({
                  sender: row.publisher.component,
                  receiver: handler.component,
                  kind: 'event',
                  name: row.event.type,
                  publication: row.event.eventId,
                })
                handler.handler(row.event)
                receiptStore.record(row.event.eventId, handler.handlerId)
              })
            } catch (error) {
              // Lead review: only this row's own receipt counts as delivered; a
              // DuplicateReceiptError a handler raises for something else is a failure.
              if (
                error instanceof DuplicateReceiptError &&
                error.eventId === row.event.eventId &&
                error.handlerId === handler.handlerId
              ) {
                continue
              }
              const previous = Object.hasOwn(row.attempts, handler.handlerId)
                ? row.attempts[handler.handlerId]
                : undefined
              const attempt = (previous === undefined ? 0 : previous) + 1
              if (attempt >= maxAttempts) {
                outbox.deadLetter(
                  row.event.eventId,
                  handler.handlerId,
                  error,
                  attempt,
                )
                held.add(holdKey)
                deadLettered = true
                break
              }
              outbox.failed(
                row.event.eventId,
                handler.handlerId,
                error,
                attempt,
                clock.now() + 2 ** (attempt - 1) * 100,
              )
            }
          }

          if (deadLettered) continue

          const complete = handlers.every((handler) =>
            bus
              .ports(handler.module)
              .receipts.has(row.event.eventId, handler.handlerId),
          )
          if (complete) outbox.markSent(row.event.eventId)
          // Review fix: ordering is per publishing aggregate, so a row that did not complete (a
          // handler failed and waits for its retry) holds its aggregate for the rest of the pass.
          else held.add(holdKey)
        }
      }

      return runs
    },
  }
}
