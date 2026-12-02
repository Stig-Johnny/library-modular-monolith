import { repositoryPolicy } from './repository-config.ts'
import { repositoryNode } from './repository-node.ts'

export type { Manifest } from './engine/manifest-grammar.ts'

export const MODULES = repositoryPolicy().library.modules.domains.map(({ id }) => id)

export const { readManifest, checkEvents } = repositoryNode
