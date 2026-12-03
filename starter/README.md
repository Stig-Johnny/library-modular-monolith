# Start a repository

Copy the contents of this directory, including `.github`, into the new repository. Adapt the owner, commands and first contract before opening the first pull request.

1. Fill in [AGENTS.md](AGENTS.md). Name the person responsible for accepting a change and the environment where checks run.
2. Describe one user-visible interaction in [contracts](contracts/README.md). Add a success test and a rejection test for it.
3. Put your real checks in `scripts/ci/check.sh`. Make the script exit unsuccessfully when a test fails or its intended test set is empty. The workflow fails until the script exists. The pinned secret scanner is included.
4. Open a PR and confirm the single job named `check` runs the scan and your tests. Require that job on the target branch in the repository settings. The workflow file supplies the check. Branch protection selects it.
5. Use the [PR template](.github/pull_request_template.md) for the work record. Write significant design choices in an [ADR](docs/adr/template.md) and record who agreed in the [decision log](docs/decisions.md).

The workflow pins checkout and the scanner to the versions reviewed for this example. The adopting repository's owner selects runtime versions and approves tool changes there. [Scanner review](https://github.com/Stig-Johnny/library-modular-monolith/blob/8ef82995059331fbbe37d3185198dcb71385475c/docs/security/gitleaks-review.md)
