// C# design-vs-code and namespace checks for the reviewed repository policy.
import { configuredDotnetExtractor } from './engine/dotnet-extraction.ts'
import { repositoryPolicy } from './repository-config.ts'

export { configuredDotnetExtractor, filesUnder, plainString, FILE_TYPES, NATIVE_WORDS,
  type DotnetResult, type DotnetViolation } from './engine/dotnet-extraction.ts'

const { library, build } = repositoryPolicy()
export const { extractDotnet, dotnetSummaryLines, outsideNamespaces } = configuredDotnetExtractor(library, build.placement)
