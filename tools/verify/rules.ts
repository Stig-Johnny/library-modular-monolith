// D52: repositories supply rule descriptions. The engine fixes each id, gate and kind.
import { configuredKind, configuredRules } from './engine/rule-register.ts'
import { repositoryPolicy } from './repository-config.ts'

export type { Rule, RuleKind } from './engine/rule-register.ts'

const { library, notes } = repositoryPolicy()
export const RULES = configuredRules(notes)
export const kindOf = configuredKind(library.roots.verifier)
