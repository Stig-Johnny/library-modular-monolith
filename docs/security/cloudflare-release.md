---
title: Cloudflare release inputs
status: Pending public release review
---

# Cloudflare release inputs

The [image and artifact review](cloudflare-image-review.md) records the three runtime inputs, their licenses, advisory inventory, permitted credential-free measurements and the outstanding Node security release. The [release design](../architecture/cloudflare-demo.md) owns the spending, session and rollback decisions. Both images run as UID/GID 65532, keep code and revision files owned by root, and carry the repository’s LICENSE and LICENSE-original.

The C# image also carries the upstream [EF Core MIT license](https://github.com/dotnet/dotnet/blob/8e0f8ed2312954727f8919d7d1c2f78b483b4ee7/src/efcore/LICENSE.txt) and SQLitePCLRaw’s [Apache-2.0 license](https://github.com/ericsink/SQLitePCL.raw/blob/a89750630f7f00038489eb41952c6edd9d189f60/LICENSE.TXT) and [NOTICE](https://github.com/ericsink/SQLitePCL.raw/blob/a89750630f7f00038489eb41952c6edd9d189f60/NOTICE.TXT). On 3 December the owner approved isolated, credential-free image testing and the reviewed image transfer scope. Public service with these dependencies remains subject to the runtime review and approval of the exact digest pair. [NuGet decision](nuget-mstest-sqlite-review.md#62-set-b-microsoftdatasqlite-10015)

## Deployment CLI

Wrangler 4.171.0 uses the [published npm manifest](https://registry.npmjs.org/wrangler/4.171.0), SHA-512 `pXilcA3/5anwhJxMXvkI+FAG6s4zReAMdIVqprK14duLgAoV6/CLBsg1Zl30nUuflUCMiIWJzDvAUiFSNJDi3w==`.

The Linux deploy tool is assembled from its own [npm lock](../../demo/cloudflare/tool/package-lock.json), SHA-256 `b3443790cf6755f525532f10764dac2bad770a2e9a082eb8c2c7007b7cecfc2c`. The [inventory check](https://github.com/Stig-Johnny/library-modular-monolith/actions/runs/47222711611) verified all 77 installed package signatures, 22 attestations, the Wrangler publisher’s release workflow and zero reported vulnerabilities at all severities. Native dependencies include workerd 1.20261201.1, esbuild 0.28.2, sharp 0.35.5 and libvips 1.3.4. Licenses include MIT, Apache-2.0, BSD, LGPL-3.0-or-later, CC0 and ISC. Package contents retain their notices. The [first build](https://github.com/Stig-Johnny/library-modular-monolith/actions/runs/47223022868) and [independent repeat build](https://github.com/Stig-Johnny/library-modular-monolith/actions/runs/47223483929) produced the identical tool archive SHA-256 `73e7bec367604c8657b02a5eadff2d59e4b3dd0b0e36195d52e62bfcdd8bc673`.

On each deployment, [the packing script](../../demo/cloudflare/tool/pack.sh) runs with npm lifecycle scripts disabled and repeats the signature, advisory and byte checks before the Cloudflare token is available. The archive exists only on the release runner. Using the tool from current reviewed main also supports an application rollback to a prior approved revision. [CLI deployment ordering](https://developers.cloudflare.com/containers/guides/deploy/) · [Registry credentials](https://developers.cloudflare.com/workers/wrangler/commands/containers/#registries-credentials)

## Image transport

The `library-demo` GitHub environment supplies `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` as secrets. The publisher validates the account ID before requesting registry credentials; the deployer validates it when staging the Worker and again before deployment. The API token is available only to the publication and deployment steps.

The credential-free CI check tests images loaded from the exact retained OCI archives. The no-network smoke uses read-only root filesystems, unprivileged UIDs and both resource limits. CI records elapsed startup time, peak cgroup memory, the source SHA and both platform-specific manifest digests. An approved manual release packaging run on main retains one bounded tar for one day using [actions/upload-artifact v7.0.2, verified release commit cf430e0](https://github.com/actions/upload-artifact/commit/cf430e030ddbb5b0abf93d22962f4752f3646cd9). The publisher copies the stored OCI objects with the runner's Skopeo, verifies both remote manifest digests, and needs no separate download action. The deployer checks its approved image catalogue against the selected commit. Updating Cloudflare's worker code and container applications is nontransactional.
