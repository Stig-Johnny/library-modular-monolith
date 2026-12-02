# V-7 migration evidence

V-7 moved the repository’s names, paths, grants and build pins into four [reviewed policy files](../../tools/verify/config). The original census found 72 core spellings in 23 production files. The [full census and evidence at the Step 5 merge](https://github.com/Stig-Johnny/library-modular-monolith/blob/5abc3e087aa2da1a48f22f2bf10d54321675a004/docs/verification/v7-baseline.md) links to the original and configured readers, input inventories and recorded outcomes at the revision where they coexisted.

Before retirement, the worker and CI checked 715 inline inputs and 1,188 disk outcomes, including 1,165 direct comparisons. Both recording modes and both aggregate command modes ran on the switched verifier. The [Step 5 review and CI](https://github.com/Stig-Johnny/library-modular-monolith/pull/166) record the exact revision.

Step 6 removed the original reader, comparison harness, recorded digests and the obsolete clone waiver for the old layout function. The original 199 fixture files and all five [renamed newsroom inputs](../../tools/verify/fixtures/newsroom) remain. The tests call the shipped gates directly and check expected results and refusals. The [verification budget](../00-plan.md#verification-budget-v-2) records the lasting cost.
