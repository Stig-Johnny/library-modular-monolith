import path from 'node:path'
import { cloneReaders } from '../../engine/clones.ts'

export { loadCloneExceptions, MINIMUM_CLONE_TOKENS, type Clone, type CloneException, type CloneViolation } from '../../engine/clones.ts'

// Review S-16: the original reader excludes only these directories at the top of each root.
export const { findClones, checkClones } = cloneReaders(relative => {
  const [top] = relative.split(path.sep)
  return top === 'fixtures' || top === 'types' || top === 'node_modules'
})
