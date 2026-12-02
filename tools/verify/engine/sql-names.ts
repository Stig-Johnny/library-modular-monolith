import type { SqlMember, SqlNames } from '../scanned.ts'

type Bindings<Name extends string> = {
  sqlTag: string
  execute: Name
  prepare: Name
  checkedCallback: string
}

/** Translate source spellings to the operation roles used by the parser. */
export function configuredSqlNames<Name extends string>(bindings: Bindings<Name>): SqlNames<Name> {
  const members = new Map<string, SqlMember<Name>>([
    [bindings.sqlTag, { kind: 'tag' }],
    [bindings.execute, { kind: 'execute', name: bindings.execute }],
    [bindings.prepare, { kind: 'prepare', name: bindings.prepare }],
  ])
  return {
    member: (word) => members.get(word),
    checkedParameter: (word) => word === bindings.checkedCallback,
  }
}
