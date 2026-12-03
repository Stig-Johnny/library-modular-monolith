import { validateLibraryConfig } from './engine/config.ts'
import { validateBuildPolicy } from './engine/policy-data.ts'
import { reviewedConfig, withConfigDirectory } from './engine/config-snapshot.ts'

// CI selects the root and project independently of the policy it asks the gate to check.
export const BUILD_TARGET = { root: 'apps/dotnet', project: 'tests/Library.Tests/Library.Tests.csproj' } as const

// The standalone pre-build gate uses two reviewed documents from the same revision.
const libraryHash = 'aa2d3ad40add73269d369d618f7892e5c501db7fcfcb3757d60ab3a49e38b865'
const buildHash = '750955f9029e7343d29258071972629c244c107ee8fdb6794fb4693b03738243'

export function bindBuildTarget(libraryInput: unknown, readBuild: () => unknown) {
  const library = validateLibraryConfig(libraryInput, 'library')
  if (library.roots.dotnet !== BUILD_TARGET.root) throw new Error('configured .NET root differs from build target')
  const build = validateBuildPolicy(readBuild(), BUILD_TARGET.project)
  const { composition, kernel, domains } = library.modules
  for (const module of [composition, kernel, ...domains]) {
    const project = library.roots.dotnetSource + '/' + module.dotnetProject + '/' + module.dotnetProject + '.csproj'
    if (!build.pins.some(pin => pin.path === project)) throw new Error('configured project is missing a build pin: ' + project)
  }
  const testRoot = library.roots.dotnetTests + '/' + library.dotnet.testAssembly + '/'
  if (!BUILD_TARGET.project.startsWith(testRoot)) throw new Error('configured test project differs from build target')
  return { library, build }
}

export function loadReviewedLibraryConfig(repo: string) {
  return withConfigDirectory(repo, 'tools/verify/config', directory =>
    validateLibraryConfig(reviewedConfig(directory, 'library.json', libraryHash), 'library'))
}

export function readReviewedBuildTarget(directory: number) {
  return bindBuildTarget(reviewedConfig(directory, 'library.json', libraryHash),
    () => reviewedConfig(directory, 'dotnet-build.json', buildHash))
}

export function loadReviewedBuildTarget(repo: string) {
  return withConfigDirectory(repo, 'tools/verify/config', readReviewedBuildTarget)
}

export function checkReviewedBuildTarget(repo: string): void {
  loadReviewedBuildTarget(repo)
}
