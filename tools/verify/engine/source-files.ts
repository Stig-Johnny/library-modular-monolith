import { readdirSync } from 'node:fs'
import path from 'node:path'
import { relativeName } from './node-layout.ts'

/** Every file under `root` whose name ends with `extension`, relative to it with "/" separators, sorted. */
export function filesUnder(root: string, extension: string): string[] {
  return readdirSync(root, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(extension))
    .map((entry) => relativeName(path.join(entry.parentPath, entry.name), root))
    .sort()
}
