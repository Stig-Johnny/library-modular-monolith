import path from 'node:path'
import { elementAt } from './checked.ts'
import { configuredLayout, relativeName, type Location } from './engine/node-layout.ts'
import { repositoryPolicy } from './repository-config.ts'

export { relativeName, type Location } from './engine/node-layout.ts'
let repositoryLayout: ReturnType<typeof configuredLayout> | undefined
export function locate(file: string, srcDir: string): Location | null {
  repositoryLayout ??= configuredLayout(repositoryPolicy().library)
  return repositoryLayout(file, srcDir)
}

const LENDING_COMPONENTS = new Set(['patron', 'book', 'dailysheet', 'patronprofile'])
const LAYERS = new Set(['domain', 'application', 'infrastructure', 'web'])

/** Frozen for the Step 5 oracle and its reviewed G6 exception. */
export const legacyLocate = function locate(file: string, srcDir: string): Location | null {
  const relative = relativeName(file, srcDir)
  if (
    relative === '' ||
    relative === '..' ||
    relative.startsWith('../') ||
    path.isAbsolute(relative)
  ) {
    return null
  }

  const parts = relative.split('/')

  if (parts.length === 1 && parts[0] === 'main.ts') {
    return { module: 'main', component: null, layer: null, role: 'main' }
  }

  if (parts[0] === 'commons' && parts.length === 2 && parts[1] === 'index.ts') {
    return { module: 'commons', component: null, layer: null, role: 'face' }
  }

  if (parts[0] === 'commons' && parts.length >= 2) {
    return { module: 'commons', component: null, layer: null, role: 'commons' }
  }

  if (parts[0] === 'catalogue') {
    if (parts.length === 2 && parts[1] === 'index.ts') {
      return {
        module: 'catalogue',
        component: 'catalogue',
        layer: null,
        role: 'face',
      }
    }
    if (parts.length === 2 && parts[1] === 'database.ts') {
      return {
        module: 'catalogue',
        component: null,
        layer: null,
        role: 'factory',
      }
    }
    if (parts.length === 2 && parts[1] === 'module.ts') {
      return {
        module: 'catalogue',
        component: null,
        layer: null,
        role: 'manifest',
      }
    }
    if (parts.length >= 3 && LAYERS.has(elementAt(parts, 1))) {
      return {
        module: 'catalogue',
        component: 'catalogue',
        layer: elementAt(parts, 1),
        role: 'layer',
      }
    }
    return null
  }

  if (parts[0] === 'lending') {
    if (parts.length === 2 && parts[1] === 'index.ts') {
      return { module: 'lending', component: 'root', layer: null, role: 'root' }
    }
    if (parts.length === 2 && parts[1] === 'database.ts') {
      return {
        module: 'lending',
        component: null,
        layer: null,
        role: 'factory',
      }
    }
    if (parts.length === 2 && parts[1] === 'module.ts') {
      return {
        module: 'lending',
        component: null,
        layer: null,
        role: 'manifest',
      }
    }
    if (parts.length >= 3 && LENDING_COMPONENTS.has(elementAt(parts, 1))) {
      if (parts.length === 3 && parts[2] === 'index.ts') {
        return {
          module: 'lending',
          component: elementAt(parts, 1),
          layer: null,
          role: 'face',
        }
      }
      if (parts.length >= 4 && LAYERS.has(elementAt(parts, 2))) {
        return {
          module: 'lending',
          component: elementAt(parts, 1),
          layer: elementAt(parts, 2),
          role: 'layer',
        }
      }
    }
    return null
  }

  return null
}
