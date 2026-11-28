import type { Bus, DomainEvent, OwnerSql } from '../../commons/index.ts'
import {
  onBookCheckedOut,
  onBookHoldCanceled,
  onBookHoldExpired,
  onBookPlacedOnHold,
  onBookReturned,
  onOverdueCheckoutRegistered,
} from './application/handlers.ts'
import type { ApplicationPorts } from './application/ports.ts'
import { createSheet } from './infrastructure/sheets.ts'

export { createDailysheetQueries } from './infrastructure/sheets.ts'
export type { DailysheetQueries } from './infrastructure/sheets.ts'

type DailysheetHandlerDependencies = {
  capability: OwnerSql
  bus: Bus
}

type Handler = (event: DomainEvent, ports: ApplicationPorts) => void

const HANDLERS: readonly (readonly [string, string, Handler])[] = [
  ['dailysheet.on-placed-on-hold', 'BookPlacedOnHold', onBookPlacedOnHold],
  ['dailysheet.on-hold-canceled', 'BookHoldCanceled', onBookHoldCanceled],
  ['dailysheet.on-hold-expired', 'BookHoldExpired', onBookHoldExpired],
  ['dailysheet.on-checked-out', 'BookCheckedOut', onBookCheckedOut],
  ['dailysheet.on-returned', 'BookReturned', onBookReturned],
  [
    'dailysheet.on-overdue-registered',
    'OverdueCheckoutRegistered',
    onOverdueCheckoutRegistered,
  ],
]

export function registerDailysheetHandlers(
  dependencies: DailysheetHandlerDependencies,
): void {
  const { capability, bus } = dependencies
  const ports = { sheet: createSheet(capability) }

  for (const [handlerId, type, handler] of HANDLERS) {
    bus.subscribe(
      { handlerId, module: 'lending', component: 'dailysheet', type },
      (event) => handler(event, ports),
    )
  }
}
