// P9-6: the two ports cover the same Node test titles, subject to the reviewed exceptions.
import { configuredParity, type ParityResult } from './engine/parity.ts'
import { repositoryPolicy } from './repository-config.ts'

export { nodeTitles, csharpNames, type NodeTitles, type ParityResult, type ParityViolation } from './engine/parity.ts'

const { library, parity } = repositoryPolicy()
export const PARITY_EXCEPTIONS: ReadonlyArray<{ title: string; reason: string }> = parity

export function checkParity(repo: string, exceptions = PARITY_EXCEPTIONS): ParityResult {
  return configuredParity(library, exceptions)(repo)
}
