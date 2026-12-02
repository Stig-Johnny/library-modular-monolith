// D50 allows a C# test to read files and grants two directory operations to its named support file.
import { outsideNamespaces } from './dotnet-extract.ts'
import { configuredDotnetTests } from './engine/dotnet-test-files.ts'
import { repositoryPolicy } from './repository-config.ts'

export { configuredDotnetTests } from './engine/dotnet-test-files.ts'

const { library, build } = repositoryPolicy()
export const checkDotnetTests = configuredDotnetTests(library, build, outsideNamespaces)
