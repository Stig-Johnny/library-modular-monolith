import path from 'node:path'
import { configuredDotnet } from '../configured-dotnet.ts'
import { loadRepositoryConfig } from '../repository-config.ts'

const { library, build, parity } = loadRepositoryConfig(path.resolve(import.meta.dirname, '../../..'))
export const candidate = configuredDotnet(library, build, parity)
