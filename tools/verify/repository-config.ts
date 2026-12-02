import { readConfigFile } from './engine/config-data.ts'
import { validateParityPolicy, validateRuleNotes } from './engine/policy-data.ts'
import { bindBuildTarget } from './repository-build-target.ts'
import { RULES } from './rules.ts'

export { BUILD_TARGET } from './repository-build-target.ts'

/** Stage the complete reviewed configuration beside the legacy gates. */
export function loadRepositoryConfig(repo: string) {
  const data = (file: string): unknown => readConfigFile(repo, 'tools/verify/config/' + file)
  const { library, build } = bindBuildTarget(data('library.json'), () => data('dotnet-build.json'))
  const parity = validateParityPolicy(data('parity-exceptions.json'))
  const notes = validateRuleNotes(data('rule-notes.json'), RULES.map(rule => rule.id))
  return { library, build, parity, notes }
}
