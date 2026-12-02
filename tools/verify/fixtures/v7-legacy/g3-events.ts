import { existsSync } from 'node:fs'
import path from 'node:path'

import { loadContracts, requireContract } from '../../contracts.ts'
import { sortViolations, type Violation } from './gate.ts'
import { ImportError, type Token } from '../../scanned.ts'
import {
  current, failure, isPunctuation, ManifestShapeError, manifestTokens, parseSection,
  takeIdentifier, takePunctuation, type Cursor, type Manifest, type SectionEntry,
} from '../../engine/manifest-grammar.ts'
export type { Manifest } from '../../engine/manifest-grammar.ts'
import { relativeName } from './layout.ts'

type ManifestModule = 'catalogue' | 'lending'
type Section = 'publishes' | 'handles'

const MODULE_COMPONENTS: Record<ManifestModule, string[]> = {
  catalogue: ['catalogue'],
  lending: ['patron', 'book', 'dailysheet', 'patronprofile'],
}

export const MODULES: ManifestModule[] = ['catalogue', 'lending']

/** Parse the one accepted manifest literal and nothing else. */
function parseManifest(tokens: Token[]): Manifest {
  const cursor: Cursor = { tokens, index: 0, declaration: 'manifest' }

  takeIdentifier(cursor, 'export')
  takeIdentifier(cursor, 'const')
  takeIdentifier(cursor, 'manifest')
  takePunctuation(cursor, '=')
  takePunctuation(cursor, '{')

  takeIdentifier(cursor, 'publishes')
  takePunctuation(cursor, ':')
  const publishes = parseSection(cursor)

  takePunctuation(cursor, ',')
  takeIdentifier(cursor, 'handles')
  takePunctuation(cursor, ':')
  const handles = parseSection(cursor)

  if (isPunctuation(current(cursor), ',')) cursor.index += 1
  takePunctuation(cursor, '}')
  takeIdentifier(cursor, 'as')
  takeIdentifier(cursor, 'const')
  if (isPunctuation(current(cursor), ';')) cursor.index += 1
  if (cursor.index !== tokens.length) failure(cursor)

  return { publishes, handles }
}

/** Read and parse one module's manifest, rejecting the same shapes G3 rejects. */
export function readManifest(file: string): Manifest {
  return parseManifest(manifestTokens(file, 'manifest'))
}

function compareSection(
  section: Section,
  entries: SectionEntry[],
  contractEdges: Map<string, Set<string>>,
  allowed: Set<string>,
  componentOrder: string[],
  file: string,
  violations: Violation[],
): void {
  const manifestEvents = new Map<string, Map<string, number>>()
  const seenComponents = new Set<string>()

  for (const entry of entries) {
    // JavaScript would keep only the last value, so a repeated key is not the accepted shape.
    if (seenComponents.has(entry.component)) {
      violations.push({
        gate: 'G3',
        rule: 'G3-manifest-shape',
        file,
        line: entry.line,
        message: `component listed twice: ${section} ${entry.component}`,
      })
      continue
    }
    seenComponents.add(entry.component)

    // R3: an unknown component's entries are not compared with the contract.
    if (!allowed.has(entry.component)) {
      violations.push({
        gate: 'G3',
        rule: 'G3-manifest-component',
        file,
        line: entry.line,
        message: `unknown component in manifest: ${entry.component}`,
      })
      continue
    }

    let seen = manifestEvents.get(entry.component)
    if (seen === undefined) {
      seen = new Map()
      manifestEvents.set(entry.component, seen)
    }
    for (const event of entry.events) {
      if (seen.has(event.name)) {
        violations.push({
          gate: 'G3',
          rule: 'G3-manifest-shape',
          file,
          line: event.line,
          message: `event listed twice: ${entry.component} ${section} ${event.name}`,
        })
        continue
      }
      seen.set(event.name, event.line)
    }
  }

  for (const component of componentOrder) {
    if (!allowed.has(component)) continue
    const fromManifest = manifestEvents.get(component) ?? new Map<string, number>()
    const fromContract = contractEdges.get(component) ?? new Set<string>()

    for (const event of fromContract) {
      if (!fromManifest.has(event)) {
        violations.push({
          gate: 'G3',
          rule: 'G3-event-edge',
          file,
          line: 1,
          message:
            section === 'publishes'
              ? `manifest misses publish: ${component} -> ${event}`
              : `manifest misses handler: ${event} -> ${component}`,
        })
      }
    }

    for (const [event, line] of fromManifest) {
      if (!fromContract.has(event)) {
        violations.push({
          gate: 'G3',
          rule: 'G3-event-edge',
          file,
          line,
          message:
            section === 'publishes'
              ? `publish not in events: ${component} -> ${event}`
              : `handler not in events: ${event} -> ${component}`,
        })
      }
    }
  }
}

/** Check the existing module manifests against the events contract. */
export function checkEvents(srcDir: string, contractsDir: string): Violation[] {
  if (!existsSync(srcDir)) return []

  const contracts = loadContracts(contractsDir)
  const contract = requireContract(contracts, 'flowchart', 'events')
  if (contract.kind !== 'flowchart') {
    throw new Error('contract events is not a flowchart')
  }
  const eventNodes = new Set(contract.eventNodes)

  const violations: Violation[] = []
  const checkedComponents = new Set<string>()
  const present: Array<{ module: ManifestModule; file: string; manifest: Manifest }> = []

  for (const module of MODULES) {
    const file = path.join(srcDir, module, 'module.ts')
    if (!existsSync(file)) {
      const indexFile = path.join(srcDir, module, 'index.ts')
      if (existsSync(indexFile)) {
        violations.push({
          gate: 'G3',
          rule: 'G3-module-missing',
          file: relativeName(indexFile, srcDir),
          line: 1,
          message: `module.ts missing for ${module}`,
        })
      }
      continue
    }

    for (const component of MODULE_COMPONENTS[module]) checkedComponents.add(component)
    const relative = relativeName(file, srcDir)

    try {
      present.push({ module, file, manifest: readManifest(file) })
    } catch (error) {
      // Review addition: a file the scanner cannot read is a G3 violation, not a crash of all.ts.
      if (error instanceof ImportError) {
        violations.push({ gate: 'G3', rule: 'G3-manifest-shape', file: relative, line: error.line, message: 'manifest not in the accepted shape' })
        continue
      }
      if (!(error instanceof ManifestShapeError)) throw error
      violations.push({
        gate: 'G3',
        rule: 'G3-manifest-shape',
        file: relative,
        line: error.line,
        message: 'manifest not in the accepted shape',
      })
    }
  }

  const contractPublishes = new Map<string, Set<string>>()
  const contractHandles = new Map<string, Set<string>>()
  for (const component of checkedComponents) {
    contractPublishes.set(component, new Set())
    contractHandles.set(component, new Set())
  }

  for (const edge of contract.edges) {
    if (eventNodes.has(edge.to) && contractPublishes.has(edge.from)) {
      contractPublishes.get(edge.from)?.add(edge.to)
    }
    if (eventNodes.has(edge.from) && contractHandles.has(edge.to)) {
      contractHandles.get(edge.to)?.add(edge.from)
    }
  }

  for (const entry of present) {
    const allowed = new Set(MODULE_COMPONENTS[entry.module])
    const relative = relativeName(entry.file, srcDir)
    compareSection(
      'publishes',
      entry.manifest.publishes,
      contractPublishes,
      allowed,
      MODULE_COMPONENTS[entry.module],
      relative,
      violations,
    )
    compareSection(
      'handles',
      entry.manifest.handles,
      contractHandles,
      allowed,
      MODULE_COMPONENTS[entry.module],
      relative,
      violations,
    )
  }

  return sortViolations(violations)
}
