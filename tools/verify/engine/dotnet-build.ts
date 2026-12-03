import { buildReaders } from './build-checks.ts'
import type { LibraryConfig } from './config.ts'
import { unique } from './config-data.ts'
import type { Placement } from './dotnet-placement.ts'
import type { validateBuildPolicy } from './policy-data.ts'

type BuildPolicy = ReturnType<typeof validateBuildPolicy>

/** The original pre-build check also recognizes a letters-only module outside the project catalog.
 * A known module uses its configured factory. The shared kernel never receives a module grant. */
function placementFor(config: LibraryConfig, policy: BuildPolicy): Placement {
  const rules = policy.placement
  const { composition, kernel, domains } = config.modules
  const { execute, prepare, createOwner } = config.dotnet.bindings
  unique([execute, prepare, rules.open, rules.driverType, rules.sqlTextType, rules.appendLiteral, rules.appendFormatted],
    'C# SQL placement bindings')
  unique([createOwner, rules.open], 'C# factory owner and open methods')
  const { factorySuffix, internalsFile } = rules
  const source = config.roots.dotnetSource
  const kernelDir = source + '/' + kernel.dotnetProject + '/'
  const prefix = source + '/' + composition.dotnetProject + '.'
  const projects = new Set(domains.map(domain => source + '/' + domain.dotnetProject))
  const factories = new Set(domains.map(domain => source + '/' + domain.dotnetProject + '/' + domain.dotnetFactory))
  const deferredFile = kernelDir + rules.deferredWorkFile
  const deferredTypes = new Set(rules.deferredWorkTypes)
  const hostFile = (name: 'transport' | 'ownerThread') => new Set(policy.hosts.map(host => host.project.slice(0, host.project.lastIndexOf('/') + 1) + host[name]))
  const transports = hostFile('transport')
  const ownerThreads = hostFile('ownerThread')
  const asynchronous = new Set(['async', 'await', 'Task'])
  const sqlFiles = new Set(rules.sqlTextFiles.map(name => kernelDir + name))
  const driver = kernel.dotnetProject + '/' + rules.driverFile
  const target = config.dotnet.testAssembly
  const modulePattern = prefix + '<Module>/'
  const { sqlCapability, sqlMethod, sqlReceiver } = config.diagnostics
  const nodeFactories = [...new Set(domains.map(domain => domain.nodeFactory))].join(' and ')
  const sqlOwnership = rules.sqlTextFiles.length ? 'belongs to ' + rules.sqlTextFiles.join(' and ') : 'has no granted source file'

  function moduleFile(file: string) {
    if (!file.startsWith(prefix) || file.startsWith(kernelDir)) return null
    const [module, name, extra] = file.slice(prefix.length).split('/')
    if (!module || !name || extra !== undefined || !/^[A-Za-z]+$/.test(module)) return null
    return { module, name }
  }

  const pattern = modulePattern + '<Module>' + factorySuffix
  const allConventional = [...factories].every(file => {
    const parts = moduleFile(file)
    return parts !== null && parts.name === parts.module + factorySuffix
  })
  const factoryScope = allConventional ? pattern : [...factories].join(', ') + ', or ' + pattern + ' for an unknown module'
  return {
    source, root: config.roots.dotnet, testAssembly: target,
    factory(file) {
      if (factories.has(file)) return true
      const part = moduleFile(file)
      return part !== null && !projects.has(prefix + part.module) && part.name === part.module + factorySuffix
    },
    internals: file => moduleFile(file)?.name === internalsFile,
    deferred: (file, word) => (file === deferredFile && deferredTypes.has(word)) || (transports.has(file) && asynchronous.has(word))
      || (ownerThreads.has(file) && (word === 'Thread' || word === 'Task')),
    sqlText: new Set([rules.sqlTextType, rules.appendLiteral, rules.appendFormatted]), sqlFiles,
    driverType: rules.driverType, driverFile: source + '/' + driver,
    methods: new Set([execute, prepare, rules.open]), open: rules.open,
    advice: {
      sql: `${rules.sqlTextType} ${sqlOwnership}; write SQL as ${sqlCapability}.${sqlMethod}($"...") (P9-2 reviews D3, S4)`,
      driver: `the SQLite driver belongs to ${driver}; a module reaches its database through ${rules.driverType} in its factory (P9-2 reviews D5, S4)`,
      factory: `only a module's database factory (${factoryScope}) opens its database, runs its schema and prepares statements, as G4 limits ${sqlReceiver}.${config.node.bindings.execute} and ${sqlReceiver}.${config.node.bindings.prepare} to ${nodeFactories} (P9-2 reviews D5, S3)`,
      internals: `InternalsVisibleTo: only ${modulePattern}${rules.internalsFile} may grant internals, and only as [assembly: InternalsVisibleTo("${target}")], never in ${kernel.dotnetProject} (D38)`,
    },
  }
}

/** Bind the pre-build checks directly to validated policy. These readers require only Node built-ins. */
export function configuredBuild(config: LibraryConfig, policy: BuildPolicy) {
  const ancestors = ['']
  const components = config.roots.dotnet.split('/')
  for (let depth = 1; depth < components.length; depth++) ancestors.push(components.slice(0, depth).join('/'))
  const packages = new Set<string>()
  const content = new Map<string, string>()
  for (const pkg of policy.packages) {
    const key = pkg.id + '@' + pkg.version
    if (pkg.direct) packages.add(key)
    content.set(key, pkg.contentHash)
  }
  const dotfiles = policy.pins.map(pin => pin.path).filter(file => file.split('/').at(-1)?.startsWith('.')).sort()
  const root = config.roots.dotnet
  let dotfileAdvice = `no dotfiles are allowed in ${root} (D31)`
  if (dotfiles.length === 1) dotfileAdvice = `the only dotfile in ${root} is the pinned ${dotfiles[0]} (D31)`
  if (dotfiles.length > 1) {
    const list = new Intl.ListFormat('en').format(dotfiles)
    dotfileAdvice = `the only dotfiles in ${root} are the pinned ${list} (D31)`
  }
  const pins: Readonly<Record<string, string>> = Object.freeze(Object.fromEntries(policy.pins.map(pin => [pin.path, pin.sha256])))
  const checks = buildReaders({
    dotfileAdvice,
    placement: placementFor(config, policy), pins,
    hostFrameworks: new Map(policy.hosts.map(host => [host.project, host.framework])),
    testProject: config.roots.dotnetTests + '/' + config.dotnet.testAssembly + '/' + config.dotnet.testAssembly + '.csproj',
    packages, content, framework: policy.framework, ancestors, verifier: config.roots.verifier,
  })
  return { ...checks, PINNED_BUILD_FILES: pins }
}
