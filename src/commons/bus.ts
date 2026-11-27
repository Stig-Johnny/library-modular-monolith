import type { DomainEvent, ModulePorts } from './event.ts'

type EventHandler = (event: DomainEvent) => void

type HandlerRegistration = {
  handlerId: string
  module: string
  component: string
  type: string
}

type RegisteredHandler = HandlerRegistration & {
  handler: EventHandler
}

type BusOptions = {
  modules: Readonly<Record<string, ModulePorts>>
}

export type Bus = {
  subscribe(registration: HandlerRegistration, handler: EventHandler): void
  seal(): void
  isSealed(): boolean
  publisherFor(module: string, component: string): (event: DomainEvent) => void
  handlersFor(type: string): readonly RegisteredHandler[]
  moduleNames(): readonly string[]
  ports(module: string): ModulePorts
}

export class WiringError extends Error {
  readonly problems: string[]

  constructor(problems: string[]) {
    const sorted = [...problems].sort()
    super('wiring differs from manifests: ' + sorted.join('; '))
    this.name = 'WiringError'
    this.problems = sorted
  }
}

export class PublisherError extends Error {
  readonly module: string
  readonly component: string
  readonly eventType: string

  constructor(component: string, module: string, eventType: string) {
    super(`${component} (${module}) may not publish ${eventType}`)
    this.name = 'PublisherError'
    this.module = module
    this.component = component
    this.eventType = eventType
  }
}

function manifestKey(module: string, component: string, type: string): string {
  return module + '|' + component + '|' + type
}

function wiringProblems(
  modules: Readonly<Record<string, ModulePorts>>,
  handlers: readonly RegisteredHandler[],
): string[] {
  const problems = new Set<string>()
  const counts = new Map<string, number>()
  const registrations = new Map<string, RegisteredHandler[]>()
  const registered = new Set<string>()
  const manifestKeys = new Set<string>()

  for (const handler of handlers) {
    counts.set(handler.handlerId, (counts.get(handler.handlerId) ?? 0) + 1)
    const key = manifestKey(handler.module, handler.component, handler.type)
    const group = registrations.get(key)
    if (group === undefined) registrations.set(key, [handler])
    else group.push(handler)
    if (Object.hasOwn(modules, handler.module)) registered.add(key)
    else problems.add(`unknown module: ${handler.module}`)
  }

  for (const [handlerId, count] of counts) {
    if (count > 1) problems.add(`duplicate handlerId: ${handlerId}`)
  }

  for (const group of registrations.values()) {
    const handler = group[0]
    if (group.length > 1 && handler !== undefined) {
      problems.add(
        `duplicate registration: ${handler.type} -> ${handler.component} (${handler.module})`,
      )
    }
  }

  const portNames = ['manifest', 'outbox', 'receipts', 'transaction'] as const
  for (const module of Object.keys(modules).sort()) {
    const ports = modules[module]
    if (ports === undefined) continue
    for (const port of portNames) {
      if (!Object.hasOwn(ports, port)) {
        problems.add(`missing port: ${port} (${module})`)
      }
    }
    if (!Object.hasOwn(ports, 'manifest')) continue
    const handles = ports.manifest.handles
    for (const component of Object.keys(handles).sort()) {
      const types = handles[component]
      if (types === undefined) continue
      for (const type of types) {
        const key = manifestKey(module, component, type)
        manifestKeys.add(key)
        if (!registered.has(key)) {
          problems.add(`missing handler: ${type} -> ${component} (${module})`)
        }
      }
    }
  }

  for (const handler of handlers) {
    if (!Object.hasOwn(modules, handler.module)) continue
    const key = manifestKey(handler.module, handler.component, handler.type)
    if (!manifestKeys.has(key)) {
      problems.add(
        `handler not in manifest: ${handler.type} -> ${handler.component} (${handler.module})`,
      )
    }
  }

  return [...problems]
}

function byHandlerId(left: RegisteredHandler, right: RegisteredHandler): number {
  if (left.handlerId < right.handlerId) return -1
  if (left.handlerId > right.handlerId) return 1
  return 0
}

const emptyHandlers: readonly RegisteredHandler[] = Object.freeze([])

export function createBus(options: BusOptions): Bus {
  // Lead review: a copy, so a module added to the caller's map later cannot skip the wiring
  // check that seal() made.
  const modules: Readonly<Record<string, ModulePorts>> = Object.freeze({ ...options.modules })
  const handlers: RegisteredHandler[] = []
  let sealed = false
  let handlersByType: Readonly<Record<string, readonly RegisteredHandler[]>> = {}

  function requireSealed(): void {
    if (!sealed) throw new Error('bus is not sealed')
  }

  return {
    subscribe(registration, handler) {
      if (sealed) throw new Error('cannot subscribe after seal()')
      handlers.push({ ...registration, handler })
    },

    seal() {
      if (sealed) return
      const problems = wiringProblems(modules, handlers)
      if (problems.length > 0) throw new WiringError(problems)
      const grouped: Record<string, RegisteredHandler[]> = {}
      for (const handler of handlers) {
        const bucket = grouped[handler.type]
        if (bucket === undefined) grouped[handler.type] = [handler]
        else bucket.push(handler)
      }
      const frozen: Record<string, readonly RegisteredHandler[]> = {}
      for (const type of Object.keys(grouped)) {
        const group = grouped[type]
        if (group === undefined) continue
        const sorted = group.sort(byHandlerId)
        const records: RegisteredHandler[] = sorted.map((handler) =>
          Object.freeze({ ...handler }),
        )
        frozen[type] = Object.freeze(records)
      }
      handlersByType = Object.freeze(frozen)
      sealed = true
    },

    isSealed() {
      return sealed
    },

    publisherFor(module, component) {
      return (event) => {
        const modulePorts = modules[module]
        const manifest =
          modulePorts !== undefined && Object.hasOwn(modulePorts, 'manifest')
            ? modulePorts.manifest
            : undefined
        const declared =
          manifest !== undefined && Object.hasOwn(manifest.publishes, component)
            ? manifest.publishes[component]
            : undefined
        const allowed = declared === undefined ? [] : declared
        if (!allowed.includes(event.type)) {
          throw new PublisherError(component, module, event.type)
        }
        if (modulePorts === undefined || !Object.hasOwn(modulePorts, 'outbox')) {
          throw new Error(`no outbox for module: ${module}`)
        }
        modulePorts.outbox.append({ event, publisher: { module, component } })
      }
    },

    handlersFor(type) {
      requireSealed()
      if (!Object.hasOwn(handlersByType, type)) return emptyHandlers
      const registered = handlersByType[type]
      return registered === undefined ? emptyHandlers : registered
    },

    moduleNames() {
      requireSealed()
      return Object.freeze(Object.keys(modules).sort())
    },

    ports(module) {
      requireSealed()
      if (!Object.hasOwn(modules, module)) {
        throw new Error(`unknown module: ${module}`)
      }
      const ports = modules[module]
      if (ports === undefined) {
        throw new Error(`unknown module: ${module}`)
      }
      return ports
    },
  }
}
