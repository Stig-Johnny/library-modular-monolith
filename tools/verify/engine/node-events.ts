import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { loadContracts, type Edge } from '../contracts.ts'
import { sortViolations, type Violation } from '../gate.ts'
import { parse, readPublisherRequests } from '../source.ts'
import { filesUnder } from './source-files.ts'
import { publisherProblem } from './publisher-owner.ts'
import { ImportError } from '../scanned.ts'
import type { LibraryConfig } from './config.ts'
import { componentIds, flowchart } from './node-domain.ts'
import {
  current, failure, isPunctuation, ManifestShapeError, manifestTokens, parseSection,
  takeIdentifier, takePunctuation, type Manifest, type SectionEntry,
} from './manifest-grammar.ts'

type Direction = keyof Manifest

/** A section names components first in either direction. Event edges point the other way for deliveries. */
function expectedEvents(components: string[], edges: Edge[], events: Set<string>, direction: Direction) {
  const expected = new Map(components.map(id => [id, new Set<string>()]))
  for (const { from, to } of edges) {
    const owner = direction === 'publishes' ? from : to
    const event = direction === 'publishes' ? to : from
    if (events.has(event)) expected.get(owner)?.add(event)
  }
  return expected
}

export function configuredEvents(config: LibraryConfig) {
  const api = config.node.bindings
  function readManifest(file: string): Manifest {
    const tokens = manifestTokens(file, api.manifest)
    const cursor = { tokens, index: 0, declaration: api.manifest }
    for (const word of ['export', 'const', api.manifest]) takeIdentifier(cursor, word)
    takePunctuation(cursor, '=')
    takePunctuation(cursor, '{')
    function section(key: string) {
      takeIdentifier(cursor, key)
      takePunctuation(cursor, ':')
      return parseSection(cursor)
    }
    const publishes = section(api.publishes)
    takePunctuation(cursor, ',')
    const handles = section(api.handles)
    if (isPunctuation(current(cursor), ',')) cursor.index++
    takePunctuation(cursor, '}')
    for (const word of ['as', 'const']) takeIdentifier(cursor, word)
    if (isPunctuation(current(cursor), ';')) cursor.index++
    if (cursor.index < tokens.length) failure(cursor)
    return { publishes, handles }
  }

  function checkEvents(srcDir: string, contractsDir: string): Violation[] {
    if (!existsSync(srcDir)) return []
    const diagram = flowchart(loadContracts(contractsDir), config.contracts.events)
    const events = new Set(diagram.eventNodes)
    const violations: Violation[] = []
    // Parse all the manifests first, preserving the legacy order when two findings share a location.
    const parsed: { file: string; manifest: Manifest; components: string[] }[] = []
    for (const domain of config.modules.domains) {
      const file = domain.nodeDirectory + '/' + domain.nodeManifest
      const absolute = path.join(srcDir, file)
      if (!existsSync(absolute)) {
        const face = domain.nodeDirectory + '/' + domain.nodeFace
        if (existsSync(path.join(srcDir, face))) violations.push({ gate: 'G3', rule: 'G3-module-missing',
          file: face, line: 1, message: `${domain.nodeManifest} missing for ${domain.id}` })
        continue
      }
      try {
        parsed.push({ file, manifest: readManifest(absolute), components: componentIds(domain) })
      } catch (error) {
        if (!(error instanceof ManifestShapeError || error instanceof ImportError)) throw error
        violations.push({ gate: 'G3', rule: 'G3-manifest-shape', file, line: error.line,
          message: `${api.manifest} not in the accepted shape` })
      }
    }

    for (const { file, manifest, components } of parsed) {
      for (const direction of ['publishes', 'handles'] as const) {
        const expected = expectedEvents(components, diagram.edges, events, direction)
        compare(manifest[direction], expected, direction, (rule, line, message) => {
          violations.push({ gate: 'G3', file, rule, line, message })
        })
      }
    }
    const publishers = config.publishers
    const manifests = new Set(config.modules.domains.map(domain => domain.nodeDirectory + '/' + domain.nodeManifest))
    for (const file of filesUnder(srcDir, '.ts')) {
      // The exact manifest grammar above already rejects all executable code.
      if (manifests.has(file)) continue
      try {
        const tree = parse(readFileSync(path.join(srcDir, file), 'utf8'), file)
        const grant = publishers.sites.find(site => site.nodeFile === file)
        const declared = readPublisherRequests(tree, publishers.nodeMember, file === publishers.nodeBus, (line, module, component) => {
          const message = publisherProblem(grant, module, component)
          if (message) violations.push({ gate: 'G3', rule: 'G3-publisher-owner', file, line, message })
        })
        if (file === publishers.nodeBus && !declared) violations.push({ gate: 'G3', rule: 'G3-publisher-owner',
          file, line: 1, message: 'publisher factory declaration missing: ' + publishers.nodeMember })
      } catch (error) {
        if (!(error instanceof ImportError)) throw error
        violations.push({ gate: 'G3', rule: 'G3-publisher-owner', file, line: error.line, message: error.message })
      }
    }
    return sortViolations(violations)
  }

  function compare(entries: SectionEntry[], expected: Map<string, Set<string>>, direction: Direction,
    issue: (rule: string, line: number, message: string) => void): void {
    const seen = new Map<string, Map<string, number>>()
    for (const { component, events, line } of entries) {
      if (seen.has(component)) {
        issue('G3-manifest-shape', line, `component listed twice: ${api[direction]} ${component}`)
        continue
      }
      const actual = new Map<string, number>()
      seen.set(component, actual)
      if (!expected.has(component)) {
        issue('G3-manifest-component', line, `unknown component in ${api.manifest}: ${component}`)
        continue
      }
      for (const event of events) {
        if (actual.has(event.name)) {
          issue('G3-manifest-shape', event.line, `event listed twice: ${component} ${api[direction]} ${event.name}`)
        } else actual.set(event.name, event.line)
      }
    }
    const publish = direction === 'publishes'
    for (const [component, required] of expected) {
      const actual = seen.get(component) ?? new Map<string, number>()
      for (const event of required) {
        if (!actual.has(event)) issue('G3-event-edge', 1, publish
          ? `${api.manifest} misses publish: ${component} -> ${event}`
          : `${api.manifest} misses handler: ${event} -> ${component}`)
      }
      for (const [event, line] of actual) {
        if (!required.has(event)) issue('G3-event-edge', line, publish
          ? `publish not in ${config.contracts.events}: ${component} -> ${event}`
          : `handler not in ${config.contracts.events}: ${event} -> ${component}`)
      }
    }
  }

  return { readManifest, checkEvents }
}
