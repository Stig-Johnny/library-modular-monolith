import { repositoryNode } from './repository-node.ts'

export { loadCloneExceptions, MINIMUM_CLONE_TOKENS, type Clone, type CloneException, type CloneViolation } from './engine/clones.ts'

export const { findClones, checkClones } = repositoryNode
