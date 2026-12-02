import { runDotnet } from '../all.ts'
import { extractDotnet, dotnetSummaryLines } from '../dotnet-extract.ts'
import { checkDotnetTests } from '../dotnet-tests.ts'
import { checkParity } from '../test-parity.ts'
import { checkProject, checkAncestors, checkCSharpPlacement, checkDotnetTree, checkLockFile } from '../dotnet-build-files.ts'

/** Exercise the shipped facades on the configured side of every comparison. */
export const candidate = {
  runDotnet, extractDotnet, dotnetSummaryLines, checkDotnetTests, checkParity,
  checkProject, checkAncestors, checkCSharpPlacement, checkDotnetTree, checkLockFile,
}
