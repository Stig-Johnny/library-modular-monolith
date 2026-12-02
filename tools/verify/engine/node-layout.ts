import path from 'node:path'
import type { LibraryConfig } from './config.ts'

export type Location = {
  module: string
  component: string | null
  layer: string | null
  role: 'main' | 'commons' | 'face' | 'layer' | 'factory' | 'root' | 'manifest'
}

/** The path relative to srcDir with "/" separators, as used in every message. */
export function relativeName(file: string, srcDir: string): string {
  return path
    .relative(path.resolve(srcDir), path.resolve(file))
    .split(path.sep)
    .join('/')
}

/** Match exact entry files first, then the directory containing a layered or shared-kernel file. */
export function configuredLayout(config: LibraryConfig) {
  const files = new Map<string, Location>()
  const directories = new Map<string, Location>()
  function bind(table: Map<string, Location>, name: string, module: string, role: Location['role'],
    component: string | null = null, layer: string | null = null): void {
    table.set(name, { module, component, layer, role })
  }
  function layers(directory: string, module: string, component: string): void {
    for (const layer of config.layers) {
      bind(directories, directory + '/' + layer.nodeDirectory, module, 'layer', component, layer.id)
    }
  }

  const { composition, kernel, domains } = config.modules
  bind(files, composition.nodeEntry, composition.id, 'main')
  bind(files, kernel.nodeDirectory + '/' + kernel.nodeFace, kernel.id, 'face')
  bind(directories, kernel.nodeDirectory, kernel.id, 'commons')
  for (const domain of domains) {
    const dir = domain.nodeDirectory
    const layout = domain.layout
    bind(files, dir + '/' + domain.nodeFactory, domain.id, 'factory')
    bind(files, dir + '/' + domain.nodeManifest, domain.id, 'manifest')
    if ('component' in layout) {
      bind(files, dir + '/' + domain.nodeFace, domain.id, 'face', layout.component)
      layers(dir, domain.id, layout.component)
    } else {
      bind(files, dir + '/' + domain.nodeFace, domain.id, 'root', layout.root)
      for (const part of layout.components) {
        const base = dir + '/' + part.nodeDirectory
        bind(files, base + '/' + layout.nodeComponentFace, domain.id, 'face', part.id)
        layers(base, domain.id, part.id)
      }
    }
  }

  return function locate(file: string, srcDir: string): Location | null {
    let name = relativeName(file, srcDir)
    let match = files.get(name)
    while (!match) {
      const end = name.lastIndexOf('/')
      if (end < 0) return null
      name = name.slice(0, end)
      match = directories.get(name)
    }
    return { ...match }
  }
}
