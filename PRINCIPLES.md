# Minimum bar for new code

Start with one behavior a user can recognize. The table shows how the same rules fit three different systems.

| Rule and evidence | Single-database serverless worker | Small Node CLI | C# service |
|---|---|---|---|
| Name the owner of each piece of data and give callers one way in. [Module boundaries](docs/adr/0001-modular-monolith.md) | Give each table one writer even when tables share a database. | Keep argument handling at the entry point. Call the command through its public function. | Expose a module entry point. Keep persistence internal. |
| Write the contract before changing an interface. Draw the interactions that matter and state the final outcome. [Diagrams as contracts](docs/adr/0004-diagrams-are-the-contract.md) | Sketch request → handler → storage and define the response. | Show an invocation, its output and its exit code. | Draw a use case once for every backend that implements it. |
| Validate external input. Reject unknown fields at trust boundaries. Inside a module, tolerate extra fields while validating the fields you use. [Runtime safety](docs/adr/0006-runtime-safety.md) | Reject an unexpected request key. Accept an additive internal event field. | Report an unknown flag. Ignore an unused field on an internal record. | Validate incoming DTO keys before calling a use case. Read known fields from versioned internal events. |
| Keep dependencies proportionate to the problem. Record the reason for adding one. [Dependency trade-offs](docs/adr/0002-zero-third-party-dependencies.md) | Use the platform database when it meets the contract. | Use the standard library for flag parsing when it suffices. | Use the existing platform or a reviewed package for a concrete need. |
| Prove the result and a failure path independently. Record what ran and who reviewed it. [Flow evidence](docs/verification/flow-recordings.md) · [Review](docs/adr/0005-ai-worker-under-review.md) | Test a valid write and the rejected input's HTTP status and database state. | Test stdout and exit status on success and misuse. | Assert the stored result. Compare observed calls to the approved diagram. |
| Keep one source per fact; generate the rest; date and own what no check reaches. | Generate the ownership table from the storage schema. | Generate usage examples from the CLI commands. | Give each illustrative sequence diagram a reviewer and review date. |

For a new change, a reviewer should be able to find the owner, the public contract, a passing example and a failing one in the PR. Change the contract with the implementation when behavior changes. Start with the [copyable files](starter/README.md) or read the [contract guide](docs/contract-format.md).
