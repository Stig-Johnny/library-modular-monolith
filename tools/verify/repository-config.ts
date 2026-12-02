import { readConfigFile } from './engine/config-data.ts'
import { validateLibraryConfig } from './engine/config.ts'
import { validateBuildPolicy, validateParityPolicy, validateRuleNotes } from './engine/policy-data.ts'
import { RULES } from './rules.ts'

// The production gate and build independently select this directory and project in ci.yml.
// Config cannot redirect the gate to another tree that happens to pass its own checks.
export const BUILD_TARGET = { root: 'apps/dotnet', project: 'tests/Library.Tests/Library.Tests.csproj' } as const

/** Stage the complete reviewed configuration beside the legacy gates. */
export function loadRepositoryConfig(repo: string) {
  const data = (file: string): unknown => readConfigFile(repo, 'tools/verify/config/' + file)
  const library = validateLibraryConfig(data('library.json'))
  if (library.roots.dotnet !== BUILD_TARGET.root) throw new Error('configured .NET root differs from build target')
  const build = validateBuildPolicy(data('dotnet-build.json'), BUILD_TARGET.project)
  const { composition, kernel, domains } = library.modules
  for (const module of [composition, kernel, ...domains]) {
    const project = library.roots.dotnetSource + '/' + module.dotnetProject + '/' + module.dotnetProject + '.csproj'
    if (!build.pins.some(pin => pin.path === project)) throw new Error('configured project is missing a build pin: ' + project)
  }
  const testRoot = library.roots.dotnetTests + '/' + library.dotnet.testAssembly + '/'
  if (!BUILD_TARGET.project.startsWith(testRoot)) throw new Error('configured test project differs from build target')
  const parity = validateParityPolicy(data('parity-exceptions.json'))
  const notes = validateRuleNotes(data('rule-notes.json'), RULES.map(rule => rule.id))
  return { library, build, parity, notes }
}

