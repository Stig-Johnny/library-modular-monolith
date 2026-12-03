import { validateLibraryConfig } from './engine/config.ts'
import { validateBuildPolicy } from './engine/policy-data.ts'
import { reviewedConfig, withConfigDirectory } from './engine/config-snapshot.ts'

// CI selects the root and project independently of the policy it asks the gate to check.
export const BUILD_TARGET = { root: 'apps/dotnet', project: 'tests/Library.Tests/Library.Tests.csproj' } as const

// The standalone pre-build gate uses two reviewed documents from the same revision.
const libraryHash = 'a441f4edead134b744f3e12353b50f419037afb9dbda5f000bddf335296530bc'
const buildHash = 'acbf69ee043306414c6cafa24b47a81c81561caadb7845933c5723fb5c950d03'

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
