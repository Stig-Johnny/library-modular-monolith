// The Node/C# test-name parity gate (P9-6): every Node test has a C# test of the same name, so the port cannot
// drop a scenario without the check saying so. A Node title is the literal first argument of a test(...) call
// in apps/node/test; a C# name is the literal DisplayName of a test in apps/dotnet/tests. A C# name with no
// Node title is fine: some rules exist only in C#. It reads text only and runs nothing.
import { parityAt } from '../../engine/parity.ts'
import type { ParityResult } from '../../engine/parity.ts'

export { nodeTitles, csharpNames, type NodeTitles, type ParityResult, type ParityViolation } from '../../engine/parity.ts'

/**
 * Node tests that need no C# test of the same name, grouped by why. An entry that goes stale (its
 * Node test is gone, or a C# test of that name exists) fails, so each group is removed when its
 * reason ends.
 */
const EXCEPTIONS_BY_REASON: ReadonlyArray<{ reason: string; titles: readonly string[] }> = [
  { reason: 'C# closes them in [TestCleanup]', titles: ['the contract databases are closed when done'] },
  // S-10 reads the data contract, which a C# test cannot parse; the extractor checks Tables.All instead.
  {
    reason: 'tools/verify/dotnet-extract.ts checks Tables.All against the data contract',
    titles: ["S-10: commons' table list matches the data contract"],
  },
  // J07-3 builds Node's patron-profile HTTP routes (test/lending/patronprofile.test.ts); the .NET
  // HTTP API is D-2 (D44).
  {
    reason: 'the .NET HTTP API is D-2',
    titles: [
      'J07-3: a hold the policy rejects returns 422 with the policy reason and changes nothing',
      'J07-3: an open-ended hold leaves numberOfDays out, and a researcher may place one',
      'J07-3: a hold for a patron the library does not know returns 404',
      'J07-3: a malformed hold request returns 400 with a reason and changes nothing',
      'J07-3: an unknown route returns 404 and another method on the holds route returns 405',
      'J07-3: only a request on a route is recorded, from the request on',
      'J07-3: the same routes are served on a real socket',
    ],
  },
]

/** The exceptions, one per Node test title. */
export const PARITY_EXCEPTIONS: ReadonlyArray<{ title: string; reason: string }> = EXCEPTIONS_BY_REASON.flatMap(
  ({ reason, titles }) => titles.map((title) => ({ title, reason })),
)

export function checkParity(repo: string, exceptions = PARITY_EXCEPTIONS): ParityResult {
  return parityAt(repo, 'apps/node/test', 'apps/dotnet/tests', exceptions)
}
