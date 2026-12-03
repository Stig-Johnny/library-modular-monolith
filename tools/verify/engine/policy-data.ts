import { listOf, record, relativePath, schemaVersion, spelling, stringsOf, unique } from './config-data.ts'

const identifier = spelling(/^[A-Za-z_][A-Za-z0-9_]*$/)
const csFile = spelling(/^[A-Za-z_][A-Za-z0-9_]*\.cs$/)
const description = spelling(/^\S(?:.*\S)?$/u)
const sha256 = spelling(/^[0-9a-f]{64}$/)
// SHA-512 is 64 bytes, so the low four bits in the last base64 digit are zero.
const sha512Base64 = spelling(/^[A-Za-z0-9+/]{85}[AQgw]==$/)

function directGrant(value: unknown, label: string): boolean {
  if (typeof value !== 'boolean') throw new Error(label + ': expected a boolean')
  return value
}

const readPlacement = record({
  factorySuffix: csFile,
  internalsFile: csFile,
  deferredWorkFile: csFile,
  deferredWorkTypes: stringsOf(spelling(/^(?:Task|ValueTask)$/)),
  sqlTextFiles: stringsOf(csFile),
  sqlTextType: identifier,
  appendLiteral: identifier,
  appendFormatted: identifier,
  driverFile: csFile,
  driverType: identifier,
  open: identifier,
})

const readBuild = record({
  schemaVersion,
  framework: spelling(/^net[0-9]+\.[0-9]+$/),
  hosts: listOf(record({ project: relativePath, framework: spelling(/^[A-Za-z][A-Za-z0-9.]*$/), transport: csFile, ownerThread: csFile })),
  pins: listOf(record({ path: relativePath, sha256 })),
  packages: listOf(record({
    id: spelling(/^[A-Za-z0-9_]+(?:[.-][A-Za-z0-9_]+)*$/),
    version: spelling(/^[0-9]+(?:\.[0-9]+){2}$/),
    contentHash: sha512Base64,
    direct: directGrant,
  })),
  placement: readPlacement,
})

/** The project selected by the build adapter comes from outside this policy (C8).
 * Source placement files are basenames under the configured shared-kernel project.
 * The factory suffix and internals file apply to the existing letters-only module
 * pattern under the production root, excluding the shared kernel (D38). */
export function validateBuildPolicy(input: unknown, expectedProject: string) {
  // Earlier v1 policies have no HTTP host or shared-framework grant.
  const source = input && typeof input === 'object' && !Array.isArray(input) ? { hosts: [], ...input } : input
  const policy = readBuild(source, 'dotnet-build')
  unique(policy.pins.map(pin => pin.path), 'build pin paths')
  unique(policy.packages.map(pkg => pkg.id.toLowerCase() + '@' + pkg.version), 'reviewed packages')
  const project = relativePath(expectedProject, 'build target')
  if (!project.endsWith('.csproj') || !policy.pins.some(pin => pin.path === project)) {
    throw new Error('the build target project must have a protected file pin')
  }

  unique(policy.hosts.map(host => host.project), 'hosting project paths')
  for (const host of policy.hosts) {
    if (!host.project.endsWith('.csproj') || !policy.pins.some(pin => pin.path === host.project)) {
      throw new Error('the hosting project must have a protected project file pin')
    }
  }

  const placement = policy.placement
  unique([placement.deferredWorkFile, placement.driverFile, ...placement.sqlTextFiles], 'shared-kernel placement files')
  unique([placement.sqlTextType, placement.appendLiteral, placement.appendFormatted, placement.driverType, placement.open],
    'SQL placement names')
  return policy
}

const readParity = record({
  schemaVersion,
  groups: listOf(record({ reason: description, titles: stringsOf(description) })),
})

export function validateParityPolicy(input: unknown) {
  const { groups } = readParity(input, 'parity-exceptions')
  unique(groups.map(group => group.reason), 'parity reasons')
  const exceptions = groups.flatMap(({ reason, titles }) => {
    if (titles.length === 0) throw new Error('parity reason has no titles: ' + reason)
    return titles.map(title => ({ title, reason }))
  })
  unique(exceptions.map(exception => exception.title), 'parity titles')
  return exceptions
}

const readNotes = record({
  schemaVersion,
  notes: listOf(record({ id: spelling(/^[A-Z][A-Z0-9]*-[a-z][a-z0-9-]*$/), summary: description, motivatedBy: description })),
})

/** Rule identities and classifications belong to the engine (D52). */
export function validateRuleNotes(input: unknown, requiredIds: readonly string[]) {
  const { notes } = readNotes(input, 'rule-notes')
  const ids = notes.map(note => note.id)
  unique(ids, 'rule notes')
  const registered = new Set(requiredIds)
  for (const id of ids) {
    if (!registered.has(id)) throw new Error('unknown rule note: ' + id)
  }
  for (const id of registered) {
    if (!ids.includes(id)) throw new Error('missing rule note: ' + id)
  }
  return notes
}
