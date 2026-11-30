import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'

import {
  createBus,
  createDispatcher,
  noFlowRecorder,
  type Clock,
  type Dispatcher,
  type FlowRecorder,
  type HttpListener,
  type HttpRequest,
  type HttpResponse,
  type IdGenerator,
  type OutboxStore,
} from './commons/index.ts'
import {
  createCatalogue,
  openCatalogue,
  type Catalogue,
} from './catalogue/index.ts'
import { createLending, openLending } from './lending/index.ts'

const MAXIMUM_DELIVERY_ATTEMPTS = 5
const MAXIMUM_DRAIN_PASSES = 100
// The flow names tools/verify/contracts.ts accepts (FLOW_NAME); src may not import tools/, and a
// name with "/" or ".." would put the log outside its directory.
const FLOW_NAME = new RegExp('^[a-z][a-z0-9-]*$')

export type Library = {
  catalogue: Catalogue
  lending: ReturnType<typeof createLending>
  /** Starts the log of one flow (G5); every message from here on is written to it. */
  recordFlow(flow: string): void
  http(request: HttpRequest): HttpResponse
  listen(options: { host: string; port: number }): Promise<HttpListener>
  drain(): void
  close(): void
}

type LibraryDependencies = {
  catalogueDatabase: string
  lendingDatabase: string
  clock: Clock
  ids: IdGenerator
  /** Where flow logs go (G5): `<dir>/node/<flow>.jsonl`. Without it, recordFlow throws. */
  flowLog?: { dir: string }
}

/**
 * The flow log writer (G5). Not exported, and G8 refuses a test that imports it: the recorder,
 * not the test, writes the evidence (D46).
 */
function openFlowLog(dir: string, flow: string): FlowRecorder {
  // node:path is refused in src (G2, D46), so the path is joined by hand; FLOW_NAME keeps "/" out.
  const appDir = `${dir}/node`
  const file = `${appDir}/${flow}.jsonl`
  mkdirSync(appDir, { recursive: true })
  // Created empty at once, overwriting an earlier run: a flow that records nothing leaves an
  // empty log, which G5 fails (review F5).
  writeFileSync(file, '')
  let seq = 0
  return {
    record(message) {
      seq += 1
      // Exactly the keys flows.ts reads; seq is the record's line in the log.
      const record = {
        flow,
        seq,
        sender: message.sender,
        receiver: message.receiver,
        kind: message.kind,
        name: message.name,
        publication: message.publication,
      }
      appendFileSync(file, `${JSON.stringify(record)}\n`)
    },
  }
}

export function drainUntilSettled(
  dispatcher: Dispatcher,
  outboxes: readonly OutboxStore[],
  maximumPasses: number,
): void {
  // A delivery loop that never settles is a bug to report, not to wait out.
  let passes = 0
  while (dispatcher.dispatchOnce() > 0) {
    passes += 1
    if (passes >= maximumPasses) {
      throw new Error(`drain did not settle after ${maximumPasses} passes`)
    }
  }
  // due() skips every row of an aggregate once one of its rows is dead-lettered, so a
  // dead-lettered row is held, not reported here, until P3's dead-letter metrics.
  const undelivered = outboxes.flatMap((outbox) =>
    outbox.due(Number.MAX_SAFE_INTEGER),
  )
  if (undelivered.length > 0) {
    const events = undelivered
      .map((row) => `${row.event.type} ${row.event.eventId}`)
      .join(', ')
    throw new Error(`drain left undelivered events: ${events}`)
  }
}

export function createLibrary(dependencies: LibraryDependencies): Library {
  const { catalogueDatabase, lendingDatabase, clock, ids, flowLog } =
    dependencies
  // One recorder for the whole app, pointed at the current flow's log by recordFlow.
  let flowRecorder: FlowRecorder = noFlowRecorder
  const recorder: FlowRecorder = {
    record(message) {
      flowRecorder.record(message)
    },
  }
  const catalogueModule = openCatalogue(catalogueDatabase)
  const lendingModule = openLending(lendingDatabase)
  const bus = createBus({
    modules: {
      catalogue: catalogueModule.ports,
      lending: lendingModule.ports,
    },
  })
  const catalogue = createCatalogue({
    catalogue: catalogueModule,
    bus,
    clock,
    ids,
    recorder,
  })
  const lending = createLending({
    lending: lendingModule,
    bus,
    clock,
    ids,
    recorder,
  })

  bus.seal()
  const dispatcher = createDispatcher({
    bus,
    clock,
    maxAttempts: MAXIMUM_DELIVERY_ATTEMPTS,
    recorder,
  })

  return {
    catalogue,
    lending,
    recordFlow(flow) {
      // A flow test that silently recorded nothing would prove nothing.
      if (flowLog === undefined) {
        throw new Error('recordFlow needs createLibrary({ flowLog })')
      }
      if (!FLOW_NAME.test(flow)) throw new Error(`not a flow name: ${flow}`)
      flowRecorder = openFlowLog(flowLog.dir, flow)
    },
    http(request) {
      return lending.http(request)
    },
    listen(options) {
      return lending.listen(options)
    },
    drain() {
      drainUntilSettled(
        dispatcher,
        [catalogueModule.ports.outbox, lendingModule.ports.outbox],
        MAXIMUM_DRAIN_PASSES,
      )
    },
    close() {
      flowRecorder = noFlowRecorder
      lendingModule.close()
      catalogueModule.close()
    },
  }
}
