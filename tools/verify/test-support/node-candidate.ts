import path from 'node:path'
import { configuredNode } from '../configured-node.ts'
import { loadRepositoryConfig } from '../repository-config.ts'

const repo = path.resolve(import.meta.dirname, '../../..')
export const candidate = configuredNode(loadRepositoryConfig(repo).library)
