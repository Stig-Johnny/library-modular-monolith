import { repositoryPolicy } from './repository-config.ts'
import { repositoryNode } from './repository-node.ts'

export type { Manifest } from './engine/manifest-grammar.ts'

type ManifestModule = 'catalogue' | 'lending'

// This public Library API promises a narrower type than the general engine.
export const MODULES: ManifestModule[] = repositoryPolicy().library.modules.domains.map(({ id }) => {
  if (id === 'catalogue' || id === 'lending') return id
  throw new Error('module outside the Library manifest API: ' + id)
})

export const { readManifest, checkEvents } = repositoryNode
