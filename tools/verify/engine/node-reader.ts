import path from 'node:path'
import { readImportGraph } from '../imports.ts'
import { parse, readBoundTree } from '../source.ts'
import type { SqlMember, SqlNames } from '../scanned.ts'
import type { LibraryConfig } from './config.ts'

/** Bind the SQL names once for this reader. The scanner decides syntax and reports
 * source spellings, and the gate decides which operations each file may perform. */
export function configuredReader(config: LibraryConfig) {
  const { bindings } = config.node
  const members = new Map<string, SqlMember<string>>([
    [bindings.sqlTag, { kind: 'tag' }],
    [bindings.execute, { kind: 'execute', name: bindings.execute }],
    [bindings.prepare, { kind: 'prepare', name: bindings.prepare }],
  ])
  const names: SqlNames<string> = {
    member: (word) => members.get(word),
    checkedParameter: (word) => word === bindings.checkedCallback,
  }
  const scanTree = (file: ReturnType<typeof parse>) => readBoundTree(file, names)
  const scanSource = (source: string, file: string) => scanTree(parse(source, file))
  return {
    scanTree,
    scanSource,
    scanImports: (source: string, file: string) => scanSource(source, file).refs,
    buildImportGraph: (srcDir: string) => readImportGraph(srcDir, scanSource, path.basename(config.roots.nodeSource)),
  }
}
