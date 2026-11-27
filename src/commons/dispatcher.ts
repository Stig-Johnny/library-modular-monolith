import type { Bus } from './bus.ts'
import type {
  Clock,
  OutboxRow,
  OutboxStore,
  ReceiptStore,
  Transaction,
} from './event.ts'

export type DispatcherOptions = {
  bus: Bus
  outboxes: Readonly<Record<string, OutboxStore>>
  receipts: Readonly<Record<string, ReceiptStore>>
  transactions: Readonly<Record<string, Transaction>>
  clock: Clock
  maxAttempts: number
}

export type Dispatcher = {
  dispatchOnce(): number
}

function moduleList(outboxes: Readonly<Record<string, OutboxStore>>): string[] {
  return Object.keys(outboxes).sort()
}

export function createDispatcher({
  bus,
  outboxes,
  receipts,
  transactions,
  clock,
  maxAttempts,
}: DispatcherOptions): Dispatcher {
  return {
    dispatchOnce(): number {
      const startedAt = clock.now()
      const modules = moduleList(outboxes)
      const due = new Map<string, OutboxRow[]>()
      for (const module of modules) {
        due.set(module, outboxes[module].due(startedAt))
      }

      const held = new Set<string>()
      let runs = 0

      for (const module of modules) {
        const outbox = outboxes[module]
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
            const receiptStore = receipts[handler.module]
            if (receiptStore === undefined) {
              throw new Error(`no receipt store for module: ${handler.module}`)
            }
            if (receiptStore.has(row.event.eventId, handler.handlerId)) continue

            const transaction = transactions[handler.module]
            if (transaction === undefined) {
              throw new Error(`no transaction for module: ${handler.module}`)
            }

            runs += 1
            try {
              transaction(() => {
                handler.handler(row.event)
                receiptStore.record(row.event.eventId, handler.handlerId)
              })
            } catch (error) {
              const attempts = outbox.failed(
                row.event.eventId,
                handler.handlerId,
                error,
                clock.now(),
              )
              if (attempts >= maxAttempts) {
                outbox.deadLetter(row.event.eventId, handler.handlerId, error)
                held.add(holdKey)
                deadLettered = true
                break
              }
            }
          }

          if (deadLettered) continue

          const complete = handlers.every((handler) => {
            const store = receipts[handler.module]
            return store !== undefined && store.has(row.event.eventId, handler.handlerId)
          })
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
