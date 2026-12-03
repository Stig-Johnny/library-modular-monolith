import type { LibraryConfig } from './config.ts'
import { configuredPlaceEdges } from './model-edges.ts'
import type { Place } from './model-format.ts'

type Tier = { component: string; layer: string | null }
type Problem = { problem: string }

export type DotnetLayout = {
  projectModules: ReadonlyMap<string, string>
  domainModules: ReadonlySet<string>
  componentContracts: ReadonlyMap<string, string>
  manifestFiles: readonly string[]
  mainFile: string
  tableListFile: string
  namespaceExample: string
  placeOf(file: string): (Place & { namespace: string }) | Problem
  namespacePlace(name: string): Place | null
  knownName(name: string): boolean
  tierOf(file: string): Tier | Problem | null
  factoryModule(file: string): string | undefined
  builtinRole(file: string, tier: Tier | null): string | null
  isKernel(file: string): boolean
  rootAllows(file: string, edge: string): boolean
  placeEdges(from: Place, to: Place): { module: string | null; component: string | null }
  nodeFactory(module: string | null): string
}

export function configuredDotnetLayout(config: LibraryConfig, factorySuffix: string): DotnetLayout {
  const { composition, kernel, domains } = config.modules
  const projectModules = new Map([composition, kernel, ...domains].map(m => [m.dotnetProject, m.id]))
  const projects = new Map(domains.map(domain => [domain.dotnetProject, domain]))
  const layers = new Map(config.layers.map(layer => [layer.dotnetFolder, layer.id]))
  const factories = new Map(domains.map(domain => [domain.dotnetProject + '/' + domain.dotnetFactory, domain.id]))
  const manifests = domains.map(domain => domain.dotnetProject + '/' + domain.dotnetManifest)
  const componentContracts = new Map<string, string>()
  const folders = new Map<string, Map<string, string>>()
  const roots = new Map<string, string>()
  const exemptions = new Map<string, Set<string>>()
  for (const domain of domains) {
    const layout = domain.layout
    if (!('components' in layout)) continue
    componentContracts.set(domain.id, layout.contract)
    const ordered = new Map<string, string>()
    for (const id of layout.dotnetComponentOrder) {
      const part = layout.components.find(component => component.id === id)
      if (!part) throw new Error('unknown component in C# folder order: ' + id)
      ordered.set(part.dotnetFolder, part.id)
    }
    folders.set(domain.id, ordered)
    const rootFile = domain.dotnetProject + '/' + domain.dotnetManifest
    roots.set(rootFile, layout.root)
    const grant = config.dotnet.rootAllowances.find(item => item.module === domain.id)
    exemptions.set(rootFile, new Set(grant?.targets.map(target => layout.root + ' --> ' + target)))
  }

  // Extraction recognizes the conventional factory in the shared project too. The pre-build
  // gate has a different rule: its factory allowance specifically excludes that project.
  const prefix = composition.dotnetProject + '.'
  const kernelName = kernel.dotnetProject.slice(prefix.length)
  if (kernel.dotnetProject.startsWith(prefix) && /^[A-Za-z]+$/.test(kernelName)) {
    factories.set(kernel.dotnetProject + '/' + kernelName + factorySuffix, kernel.id)
  }

  function placeOf(file: string) {
    const [project = '', name, ...rest] = file.split('/')
    const module = projectModules.get(project)
    if (name === undefined || module === undefined) {
      return { problem: 'a C# file outside the projects (' + [...projectModules.keys()].join(', ') + ')' }
    }
    const domain = projects.get(project)
    if (domain && !rest.length) {
      const allowed = [domain.dotnetManifest, domain.dotnetFactory, ...domain.dotnetExtraTopFiles]
      if (!allowed.includes(name)) {
        return { problem: `a top-level ${domain.displayName} file is one of ${allowed.join(', ')}, as Node's ${domain.nodeDirectory}/ holds only ${domain.nodeFace}, ${domain.nodeFactory} and ${domain.nodeManifest}` }
      }
    }
    const mapping = folders.get(module)
    if (!mapping || !rest.length) return { module, component: roots.get(file) ?? null, namespace: project }
    const component = mapping.get(name)
    if (component === undefined) {
      return { problem: `${project}/${name} is not a ${module} component folder (${[...mapping.keys()].join(', ')})` }
    }
    return { module, component, namespace: project + '.' + name }
  }

  function namespacePlace(name: string): Place | null {
    // Project names may themselves have several segments. Match the longest complete prefix.
    let project = name
    while (!projectModules.has(project)) {
      const end = project.lastIndexOf('.')
      if (end < 0) return null
      project = project.slice(0, end)
    }
    const module = projectModules.get(project)
    if (module === undefined || (project === composition.dotnetProject && project !== name)) return null
    const domain = projects.get(project)
    if (!domain || !('root' in domain.layout)) return { module, component: null }
    const folder = name.slice(project.length + 1).split('.')[0] ?? ''
    return { module, component: folder ? folders.get(module)?.get(folder) ?? null : domain.layout.root }
  }

  function tierOf(file: string) {
    const [project = '', ...parts] = file.split('/')
    const domain = projects.get(project)
    if (!domain || !parts.length) return null
    const flat = 'component' in domain.layout
    const depth = flat ? 0 : 1
    const component = 'component' in domain.layout ? domain.layout.component : folders.get(domain.id)?.get(parts[0] ?? '')
    if (component === undefined || parts.length <= depth) return null
    if (parts.length === depth + 1) {
      return !flat || parts[0] === domain.dotnetManifest ? { component, layer: null } : null
    }
    const layer = layers.get(parts[depth] ?? '')
    if (layer === undefined) {
      const directory = [project, ...parts.slice(0, depth + 1)].join('/')
      return { problem: `${directory} is not a layer folder (${[...layers.keys()].join(', ')})` }
    }
    return { component, layer }
  }

  return {
    projectModules, domainModules: new Set(domains.map(domain => domain.id)), componentContracts, manifestFiles: manifests,
    mainFile: composition.dotnetProject + '/' + composition.dotnetEntry,
    tableListFile: kernel.dotnetProject + '/' + kernel.dotnetTableFile,
    namespaceExample: composition.dotnetProject + '.X', placeOf, namespacePlace, tierOf,
    knownName: name => [...projectModules.keys()].some(project => name.startsWith(project + '.') ||
      (project !== composition.dotnetProject && name === project)),
    builtinRole: (file, tier) => tier ? tier.layer ?? 'face' : roots.get(file) ??
      (file.startsWith(composition.dotnetProject + '/') ? composition.id : null),
    factoryModule: file => factories.get(file),
    isKernel: file => file.startsWith(kernel.dotnetProject + '/'),
    rootAllows: (file, edge) => exemptions.get(file)?.has(edge) ?? false,
    placeEdges: (from, to) => configuredPlaceEdges(componentContracts, from, to),
    nodeFactory: module => {
      const domain = domains.find(domain => domain.id === module)
      if (!domain) throw new Error('no Node domain factory for ' + module)
      return domain.nodeFactory
    },
  }
}
