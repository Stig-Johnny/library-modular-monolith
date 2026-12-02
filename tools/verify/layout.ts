import { configuredLayout, type Location } from './engine/node-layout.ts'
import { repositoryPolicy } from './repository-config.ts'

export { relativeName, type Location } from './engine/node-layout.ts'
let repositoryLayout: ReturnType<typeof configuredLayout> | undefined
export function locate(file: string, srcDir: string): Location | null {
  repositoryLayout ??= configuredLayout(repositoryPolicy().library)
  return repositoryLayout(file, srcDir)
}
