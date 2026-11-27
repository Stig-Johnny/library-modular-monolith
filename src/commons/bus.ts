import type { DomainEvent, Manifest, OutboxStore } from './event.ts'

export type EventHandler = (event: DomainEvent) => void

export type HandlerRegistration = {
  handlerId: string
  module: string
  component: string
  type: string
}

export type RegisteredHandler = HandlerRegistration & {
  handler: EventHandler
}

export type BusOptions = {
  manifests: Readonly<Record<string, Manifest>>
  outboxes: Readonly<Record<string, OutboxStore>>
}

export type Bus = {
  subscribe(registration: HandlerRegistration, handler: EventHandler): void
  seal(): void
  publisherFor(module: string, component: string): (event: DomainEvent) => void
  handlersFor(type: string): readonly RegisteredHandler[]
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
  manifests: Readonly<Record<string, Manifest>>,
  handlers: readonly RegisteredHandler[],
): string[] {
  const problems = new Set<string>()
  const counts = new Map<string, number>()
  const registered = new Set<string>()
  const manifestKeys = new Set<string>()

  for (const handler of handlers) {
    counts.set(handler.handlerId, (counts.get(handler.handlerId) ?? 0) + 1)
    registered.add(manifestKey(handler.module, handler.component, handler.type))
  }
  for (const [handlerId, count] of counts) {
    if (count > 1) problems.add(`duplicate handlerId: ${handlerId}`)
  }

  for (const module of Object.keys(manifests).sort()) {
    const handles = manifests[module].handles
    for (const component of Object.keys(handles).sort()) {
      for (const type of handles[component]) {
        const key = manifestKey(module, component, type)
        manifestKeys.add(key)
        if (!registered.has(key)) {
          problems.add(`missing handler: ${type} -> ${component} (${module})`)
        }
      }
    }
  }

  for (const handler of handlers) {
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

export function createBus({ manifests, outboxes }: BusOptions): Bus {
  const handlers: RegisteredHandler[] = []
  let sealed = false

  return {
    subscribe(registration, handler) {
      if (sealed) throw new Error('cannot subscribe after seal()')
      handlers.push({ ...registration, handler })
    },

    seal() {
      if (sealed) return
      const problems = wiringProblems(manifests, handlers)
      if (problems.length > 0) throw new WiringError(problems)
      sealed = true
    },

    publisherFor(module, component) {
      return (event) => {
        const manifest = manifests[module]
        const allowed = manifest === undefined ? [] : manifest.publishes[component] ?? []
        if (!allowed.includes(event.type)) {
          throw new PublisherError(component, module, event.type)
        }
        const outbox = outboxes[module]
        if (outbox === undefined) {
          throw new Error(`no outbox for module: ${module}`)
        }
        outbox.append({ event, publisher: { module, component } })
      }
    },

    handlersFor(type) {
      return handlers.filter((handler) => handler.type === type).sort(byHandlerId)
    },
  }
}
