import path from 'node:path'

import { repositoryPolicy } from './repository-config.ts'
import { repositoryNode } from './repository-node.ts'

export { compare, contractEdges, summaryLine, type Comparison, type ExtractResult, type Place } from './engine/model-format.ts'
export const { placeEdges, extractActual, renderActual, summaryLines } = repositoryNode

if (import.meta.main) {
  const repo = path.resolve(import.meta.dirname, '../..')
  const { roots } = repositoryPolicy().library
  const diagrams = repositoryNode.extractDiagrams(path.join(repo, roots.nodeSource), path.join(repo, roots.contracts))
  process.stdout.write(repositoryNode.renderDiagrams(diagrams, process.env.GIT_COMMIT))
}
