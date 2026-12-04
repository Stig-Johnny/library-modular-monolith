export type RuleKind = 'design' | 'worker'
export type Rule = { id: string; gate: string; kind: RuleKind; summary: string; motivatedBy: string }

/** These identities and classifications are gate policy. Only the two prose fields come from a repository. */
const identities: { id: string; gate: string; kind: RuleKind }[] = []
function register(gate: string, kind: RuleKind, names: string): void {
  for (const id of names.split(/\s+/)) identities.push({ id, gate, kind })
}

register('G1', 'design', `G1-scan G1-source-layout G1-loading G1-manifest-import G1-database-import G1-module-edge
G1-past-face G1-component-edge G1-cycle G1-container`)
register('G2', 'design', `G2-scan G2-builtin G2-own-face G2-layer-edge`)
register('G3', 'design', `G3-module-missing G3-manifest-shape G3-manifest-component G3-event-edge G3-publisher-owner`)
register('G4', 'design', `G4-scan G4-sql-tag G4-factory-call G4-sql-unreadable G4-table-owner`)
register('G6', 'design', `G6-scan G6-clone G6-exception`)
register('G7', 'design', `G7-reviewed-install`)
register('G8', 'design', `G8-scan`)
register('G8', 'worker', `G8-cast-reason G8-unused-export G8-assert-in-if`)
register('G8', 'design', `G8-flow-log-writer G8-test-reads-only`)
register('DOTNET', 'design', `CS-layout CS-unknown-name CS-module-edge CS-component-edge CS-event-edge CS-data-edge
CS-layer-edge CS-builtin CS-file-types CS-refused-form CS-factory-sql CS-manifest-literal
CS-table-list CS-publisher-owner`)
register('DOTNET-TESTS', 'design', `CS-test-reads-only`)
register('PARITY', 'design', `PARITY-unreadable PARITY-missing PARITY-exception`)
register('BUILD-FILES', 'design', `NET-ancestor NET-tree NET-pin NET-project NET-lock CS-sqlite-extension CS-unsafe
CS-collection-expressions CS-params-span CS-unreadable-code CS-internals CS-synchronous
CS-reflection CS-sql-placement`)

register('DOCS', 'design', `DOCS-frontmatter DOCS-links DOCS-decisions DOCS-generated DOCS-line-numbers DOCS-freshness DOCS-diagrams`)

export const ruleIds = identities.map(rule => rule.id)
const kinds = new Map(identities.map(({ id, kind }) => [id, kind]))

export function configuredKind(verifier: string) {
  return function kindOf(id: string): RuleKind {
    const kind = kinds.get(id)
    if (kind === undefined) throw new Error(`internal: rule ${id} is not in ${verifier}/rules.ts`)
    return kind
  }
}

/** Preserve engine order even if the repository reorders the notes. */
export function configuredRules(notes: readonly Pick<Rule, 'id' | 'summary' | 'motivatedBy'>[]): readonly Rule[] {
  const byId = new Map(notes.map(note => [note.id, note]))
  return identities.map(identity => {
    const note = byId.get(identity.id)
    if (!note) throw new Error('missing rule note: ' + identity.id)
    return { ...identity, summary: note.summary, motivatedBy: note.motivatedBy }
  })
}
