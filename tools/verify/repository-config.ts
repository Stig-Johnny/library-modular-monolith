import path from 'node:path'
import { readConfigFile } from './engine/config-data.ts'
import { reviewedConfig, withConfigDirectory } from './engine/config-snapshot.ts'
import { validateParityPolicy, validateRuleNotes } from './engine/policy-data.ts'
import { bindBuildTarget, readReviewedBuildTarget } from './repository-build-target.ts'
import { ruleIds } from './engine/rule-register.ts'

export { BUILD_TARGET } from './repository-build-target.ts'

function bindPolicy(target: ReturnType<typeof bindBuildTarget>, data: (file: string) => unknown) {
  if (target.library.roots.verifier !== 'tools/verify') throw new Error('configured verifier root differs from the shipped test facades')
  const parity = validateParityPolicy(data('parity-exceptions.json'))
  const notes = validateRuleNotes(data('rule-notes.json'), ruleIds)
  return { ...target, parity, notes }
}

/** Read a caller-supplied policy from a stable input tree for validation and comparison. */
export function loadRepositoryConfig(repo: string) {
  const data = (file: string) => readConfigFile(repo, 'tools/verify/config/' + file)
  return bindPolicy(bindBuildTarget(data('library.json'), () => data('dotnet-build.json')), data)
}

const reviewedNotes: Readonly<Record<string, string>> = {
  'parity-exceptions.json': '40d540e99f3a2e8e5c28fd53c10919ba11a571c6609db6c0dc5667ce7784c0dd',
  'rule-notes.json': 'c3e9bef7bd697106b7a25ca4dbcbfe3edb703a85af3c4cc6977f0afee7c89300',
}

/** All production gate settings come from reviewed bytes in the verifier's own checkout. */
export function repositoryPolicy() {
  const repo = path.resolve(import.meta.dirname, '../..')
  return withConfigDirectory(repo, 'tools/verify/config', directory =>
    bindPolicy(readReviewedBuildTarget(directory), file => {
      const digest = reviewedNotes[file]
      if (!digest) throw new Error('unreviewed configuration document: ' + file)
      return reviewedConfig(directory, file, digest)
    }))
}
