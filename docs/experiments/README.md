# Experiments

The project used a metered AI worker to port a library to two languages. Its VM, model choice, spending cap and verification costs describe this particular trial.

- [Worker and VM boundary](worker.md#boundary) — what the worker could change and who could accept it.
- [Job ledger and cost](worker-records.md#job-ledger) — measured attempts, rework and model requests.
- [Verification budget](verification-budget.md) — gate size and runtime as the two ports grew.
- [Plain JavaScript pilot](plain-javascript.md) — what another repository would need to exercise the verifier.

For practices to adopt in another project, start with the [principles](../../PRINCIPLES.md) and [starter](../../starter/README.md).
