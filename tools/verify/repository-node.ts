import { configuredNode } from './configured-node.ts'
import { repositoryPolicy } from './repository-config.ts'

/** The post-install gates run against the reviewed policy of this checkout. */
export const repositoryNode = configuredNode(repositoryPolicy().library)
