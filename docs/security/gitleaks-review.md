APPROVE v8.30.1 (conditional: ship it ONLY with the fail-closed wrapper in section 5; the bare binary exits 0 on git errors)

# gitleaks security review for library-modular-monolith CI

- Reviewer: Claude (claude-opus-5-5), subagent of the lead. Written 2026-11-30T16:05:22Z.
- Scope: run a pinned gitleaks release binary in the required job `check` of the public repo
  Stig-Johnny/library-modular-monolith (ubuntu-24.04, read-only token, no secrets) to scan the push or pull-request commit range.
- Candidates: v8.18.4 (the organisation's current pin) and v8.30.1 (latest release, per `gh api repos/gitleaks/gitleaks/releases/latest`).
- Nothing downloaded was executed. The binaries were only hashed, listed with `tar -tzvf`, and streamed through `strings` to read the Go version.
- Work files were kept in the lead's scratchpad: the tarballs and checksums, and the source shallow-cloned at each tag.

## 0. Verdict and reasons

Recommend **v8.30.1**, linux_x64 sha256 `551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb`.

| | v8.18.4 | v8.30.1 |
|---|---|---|
| Published (releases API) | 2024-06-14T15:38:27Z | 2026-03-21T02:17:58Z |
| Go toolchain in the binary (`strings`) | go1.22.1 | go1.24.11 (go.mod `go 1.24.11`) |
| Go stdlib advisories matching that toolchain (vulndb.zip from vuln.go.dev, 2026-11-30; naive version-range match, not govulncheck reachability) | 78 | 48 |
| Default rules (`[[rules]]` in config/gitleaks.toml) | 173 | 222 |
| Command for a commit range | `gitleaks detect --source . --log-opts=<range>` | `gitleaks git . --log-opts=<range>`. `detect` has been deprecated since v8.19.0 (README.md:168 on master, and the v8.19.0 notes, #1504). <!-- allow-line-number: location in the reviewed upstream revision --> |
| Exit code when `git log` fails (bad range, stderr) | **0, "no leaks found"**. The `err` shadowing at cmd/detect.go:88 means `findingSummaryAndExit` (cmd/detect.go:99) always gets nil. Upstream issue #1450 reported it; PR #1461 fixed it in v8.19.0. | **0, "no leaks found"**. sources/git.go:420 passes the git error to `yield`, and detect/detect.go:228-231 logs it and returns nil. This is a regression suspected to come from #1872 (v8.27.0). Issues #1981 and #2129 are OPEN, and fix PR #2203 is OPEN (checked 2026-11-30). <!-- allow-line-number: location in the reviewed upstream revision --> |
| Release signing or provenance | none | none (same, see section 2) |
| Independent hash source | checksums.txt only (same release). It is also corroborated by cashapp/hermit-packages `gitleaks.hcl`. | checksums.txt **plus** the GitHub-computed asset `digest` field in the releases API, which matches. It is also corroborated by public pins such as Tencent/LoopForge `scripts/scan-secrets.sh`. |

Why v8.30.1:

1. Both versions fail **open** on git errors, so the wrapper guard in section 5 is mandatory either way. The old version's one advantage, "known in the org", does not buy correctness.
2. v8.30.1 has a newer toolchain and dependency set, with fewer stdlib advisories (48 against 78). Upstream release notes record these security fixes in between:
   - #1868, "Fix: CVEs on go and go crypto" (v8.28.0).
   - #2002, "switch to Go 1.24" (v8.30.1).
   - #2040, which removes `env`, `expandenv` and `getHostByName` from report templates (v8.30.1; report/template.go:33-36). <!-- allow-line-number: location in the reviewed upstream revision -->
3. v8.30.1 has 49 more default rules, and its AWS rule is better (`[A-Z2-7]{16}` with an entropy floor). Coverage is the point of the control.
4. The pin has a second, GitHub-side digest (section 2).

Costs and caveats of v8.30.1:

- The binary is 3x larger (21.9 MB against 7.0 MB).
- It has more dependencies, including archive codecs (brotli, klauspost/compress, rardecode, xz) with open advisories. They are reached only when `--max-archive-depth` is greater than 0; the default is 0 (cmd/root.go:92, sources/file.go:59-75). We leave it at 0. <!-- allow-line-number: location in the reviewed upstream revision -->
- golang.org/x/crypto v0.35.0 has 19 advisories, all in ssh, ssh/agent or openpgp. Claude's reading: they are not reachable from a git scan, because no ssh or network code is in the scan path (section 3).
- The toolchain is old: go1.24.11 still matches 48 stdlib advisories, mostly net/http, crypto/tls and html/template, which are not used by a git scan. Claude's inference from Go's two-release support policy is that Go 1.24 is out of upstream support by now.
- Upstream is in maintenance mode. master README.md:12 says: "Gitleaks is feature complete. I'm not merging new features into Gitleaks. Future releases will be security patches only. I'm shifting my focus to Betterleaks". There has been no release since 2026-03-21; master is 8 months of docs, CI and dependabot commits (`compare v8.30.1...master`). <!-- allow-line-number: location in the reviewed upstream revision -->
- The organisation's other CI and the lead's pre-push habit use 8.18.4. If this repo's CI runs 8.30.1, run the **same** 8.30.1 binary for the local pre-push scan of this repo, or a local "clean" can still fail CI.

## 1. Author trust

All values come from `gh api repos/gitleaks/gitleaks` and related endpoints, checked 2026-11-30.

- **Project.** The repo was created 2018-01-27 and is owned by the organisation `gitleaks`. It has 31,446 stars and 2,426 forks. It is not archived, and its last push was 2026-11-25. Licence: MIT.
- **People.** There are 234 contributors (including anonymous ones), from the `Link: …page=234` header of `contributors?per_page=1&anon=1`. Top committers are zricethezav (Zachary Rice, 671 commits, the author of every release since at least v8.19.1) and rgmz (126). The organisation lists no public members.
- **Release cadence (count per year).** 2018: 40, 2019: 10, 2020: 26, 2021: 26, 2022: 44, 2023: 10, 2024: 16, 2025: 17, 2026: 1 (v8.30.1).
- **Advisories.**
  - `repos/gitleaks/gitleaks/security-advisories`: 0.
  - GitHub Advisory DB `advisories?ecosystem=go&affects=github.com/zricethezav/gitleaks/v8`: 0, and for `…/gitleaks/gitleaks/v8`: 0. The negative control, `affects=golang.org/x/crypto`, returns 26, so the query works.
  - The Go vulnerability DB (`https://vuln.go.dev/index/modules.json`, modified up to 2026-11-24) has no gitleaks entry. The control: `golang.org/x/crypto` is present.
  - The module path is `github.com/zricethezav/gitleaks/v8` (go.mod:1 at both tags). <!-- allow-line-number: location in the reviewed upstream revision -->
- **Security policy.** There is no SECURITY.md at v8.30.1. One was added on master in commit 1207d58159 ("chore: supply-chain hardening", 2026-05-30, together with CODEOWNERS and dependabot), and it is unreleased.

## 2. The release artefacts

Both tarballs and checksums were downloaded with `curl --fail --proto '=https' --tlsv1.2`, each version into its own new, empty directory.

| | v8.18.4 | v8.30.1 |
|---|---|---|
| Tarball | `gitleaks_8.18.4_linux_x64.tar.gz` | `gitleaks_8.30.1_linux_x64.tar.gz` |
| Size (bytes) | 2,903,447 | 8,230,402 |
| sha256 (`shasum -a 256`) | `ba6dbb656933921c775ee5a2d1c13a91046e7952e9d919f9bac4cec61d628e7d` | `551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb` |
| Line in checksums.txt | identical, `shasum -c` OK | identical, `shasum -c` OK |
| GitHub asset `digest` (releases API) | none recorded | `sha256:551f6fc8…70eb`, matches |
| checksums.txt sha256 | `6f2a2620b5a3e8595a5480d25504040299eaf2189ad30cc1adcbd0ff5dcc4aa0` (1,099 B) | `061476c21adaf5441516f96f185c1a4706a83cd6329b9b38762271b3d4a52fae` (999 B; the API digest matches) |
| `tar -tzvf` | `LICENSE` 1069, `README.md` 16772, `gitleaks` 6959256 (rwxr-xr-x), owner `zrice/staff` | `LICENSE` 1069, `README.md` 29998, `gitleaks` 21958840 (rwxr-xr-x), owner `zrice/staff` |
| darwin_arm64 sha256 (from checksums.txt; not downloaded) | `a480d8593acd8215b22402cf0f3f88b01dcd3610c63b5391db640f7767e62104` | `b40ab0ae55c505963e365f271a8d3846efbc170aa17f2607f13df610a9aeb6a5` (the API digest agrees) |

Each archive holds exactly three members, with no paths, links or extra files. The binaries are `CGO_ENABLED=0`, so they are static.

**Signing and provenance: none, for either version.**

- The release asset lists hold only archives and `checksums.txt`. There is no `.sig`, `.pem`, `.asc`, `.sbom` or `.intoto.jsonl`.
- `gh api repos/gitleaks/gitleaks/attestations/sha256:<tarball digest>` returns 404 for both tarballs.
- `.goreleaser.yml` at both tags, and on master, has no `signs`, `sboms` or attestation sections.
- `.github/workflows/release.yml` builds only the Docker image. No workflow builds the binaries.
- The archive member owner `zrice/staff` (a macOS user and group) suggests the binaries were built with goreleaser on the maintainer's own machine, not in CI. That is Claude's inference.

Consequences:

- Nothing upstream proves who built the binary, so a CI step cannot verify a signature.
- The control we do have is **pinning the sha256 that was observed today** (trust on first use). A later upload, tag move or account compromise upstream cannot change what CI runs. A hash mismatch fails the job.
- v8.30.1's GitHub-side digest is computed by GitHub when the file is uploaded. It shows the file has not changed since upload, but not who uploaded it.

## 3. Behaviour (from the source at the tag; nothing was executed)

The tags were cloned with `--depth 1`: v8.18.4 resolves to commit 02808f45d038526bfcceebcbf6421c1047997ff9 (through an annotated tag object) and v8.30.1 to 83d9cd684c87d95d656c1458ef04895a7f1cbd8e.

**Network: none in the scan path.**

- A grep of all non-test `.go` files for `net/http`, `net.Dial`, `http.Get/Post/Client/NewRequest`, `api.github.com`, `releases/latest`, `telemetry` and `viper/remote` found:
  - v8.18.4: no hits.
  - v8.30.1: the only hit is cmd/diagnostics.go, which imports `net/http/pprof` and calls `http.ListenAndServe("localhost:6060")` (line 142). That runs only with `--diagnostics=http`, which is opt-in (cmd/root.go:96). We do not pass it. <!-- allow-line-number: location in the reviewed upstream revision -->
- There is no update check, no telemetry, and no remote config. Viper is used without its remote provider.
- Sprig's `getHostByName` could make a DNS lookup from a report *template*. v8.30.1 deletes it (report/template.go:36), and we do not use `--report-format template`. <!-- allow-line-number: location in the reviewed upstream revision -->

**Subprocesses: only `git`.**

- `git -C <src> log -p -U0 <log-opts>` (v8.30.1 sources/git.go:91; v8.18.4 sources/git.go:48). <!-- allow-line-number: location in the reviewed upstream revision -->
- `git -C <src> cat-file blob <c>:<path>`, only for archive blobs (v8.30.1 sources/git.go:209). <!-- allow-line-number: location in the reviewed upstream revision -->
- `git ls-remote --quiet --get-url` (v8.30.1 sources/git.go:485), to build finding links. git's documentation says `--get-url` expands the URL "and exit[s] without talking to the remote", so it makes no network call. <!-- allow-line-number: location in the reviewed upstream revision -->
- `git log` does not run external diff drivers unless `--ext-diff` is given. Textconv drivers need local git config, which a fresh runner does not have.

**What gitleaks reads:**

- The git history through `git log`.
- Its config, in this order (v8.30.1 cmd/root.go:145-189): <!-- allow-line-number: location in the reviewed upstream revision -->
  1. `--config`
  2. `$GITLEAKS_CONFIG`
  3. `$GITLEAKS_CONFIG_TOML`
  4. `<source>/.gitleaks.toml`
  5. the embedded default (config/config.go:19, `//go:embed gitleaks.toml`) <!-- allow-line-number: location in the reviewed upstream revision -->
- `.gitleaksignore` from the `--gitleaks-ignore-path` (default `.`) **and always** from `<source>/.gitleaksignore` (cmd/root.go:300-320). <!-- allow-line-number: location in the reviewed upstream revision -->
- Inline `gitleaks:allow` comments, unless `--ignore-gitleaks-allow` is set.

Points 4 and the two ignore sources mean **the scanned repository itself can weaken the scan**: a PR can add `.gitleaks.toml` or `.gitleaksignore` (section 5 refuses both).

**What gitleaks writes:**

- Logs and the banner go to stderr (zerolog ConsoleWriter, logging/log.go:13). <!-- allow-line-number: location in the reviewed upstream revision -->
- The `--report-path` file, if one is given.
- `--diagnostics` files, only if that flag is given.
- Nothing else.

**Exit codes (v8.30.1 cmd/root.go):**

| Exit | Cause |
|---|---|
| 0 | No findings. **Also 0 when `git log` failed** (the bug above). |
| `--exit-code` (default 1) | Leaks found (line 498). <!-- allow-line-number: location in the reviewed upstream revision --> |
| 1 | Scan error that propagates (line 494), and every `logging.Fatal()`. <!-- allow-line-number: location in the reviewed upstream revision --> |
| 126 | Unknown flag (line 228). <!-- allow-line-number: location in the reviewed upstream revision --> |
| 2 | A Go runtime panic. |

v8.18.4 behaves the same, except that the git-error path also exits 0, through the shadowing bug.

- Upstream issue #1981 (open) reproduces the v8.30.1 case: `gitleaks git --log-opts="--invalid"` prints `ERR [git] fatal: …`, then `ERR error="stderr is not empty"`, then `INF no leaks found`, and `echo $?` gives 0.
- Issue #2129 (open, v8.30.1) shows that *any* stderr output from `git log` ends the scan silently with exit 0.

**Exact range scan:**

- Use `gitleaks git . --log-opts="<A>..<B>"`. It runs `git -C . log -p -U0 <A>..<B>`.
- gitleaks splits `--log-opts` on single spaces (sources/git.go:78) and warns on quoted values (#1153). So pass a bare `A..B` with no quotes inside. <!-- allow-line-number: location in the reviewed upstream revision -->
- Without `--log-opts` it scans `--full-history --all` (sources/git.go:93). <!-- allow-line-number: location in the reviewed upstream revision -->

**Fail closed.** Every one of these is required:

1. Set `--exit-code 3` so that leaks are distinguishable from errors.
2. Validate the range with `git rev-list --count` first, and require at least one commit.
3. Treat any `ERR`, `FTL` or `PNC` log line as failure, even on exit 0.
4. Treat any exit code other than 0 as failure.
5. Refuse repo-supplied `.gitleaks.toml` and `.gitleaksignore`.
6. Pass `--ignore-gitleaks-allow`.

**Public-log hygiene.** The repository is public, so its Actions logs are public. Always pass `--redact` (100%) and never `--verbose` without it. Print only rule, file, line and commit from the JSON report, and never upload the report as an artifact.

## 4. Licence

- MIT License, "Copyright (c) 2019 Zachary Rice". It is identical at both tags (repo `LICENSE`, also shipped in the tarball).
- MIT requires the notice to be kept only when the software is redistributed ("included in all copies or substantial portions"). CI downloads and runs the binary without redistributing it, so **no copy needs to be kept in the repository**.
- Record the name and version in the approved-tools entry. If the binary or config is ever vendored or committed, commit `LICENSE` beside it.

## 5. CI step, ready for review

Notes on the job:

- Keep the repo's existing SHA-pinned `actions/checkout`.
- `fetch-depth: 0` is needed: the push `before` and the PR base must exist locally. With it, a PR checkout contains both base.sha and head.sha, because head.sha is a parent of the merge ref.
- Expressions go through `env:` only.

```yaml
  check:
    runs-on: ubuntu-24.04
    permissions:
      contents: read
    steps:
      - uses: actions/checkout@<existing pinned sha>
        with:
          fetch-depth: 0
          persist-credentials: false
      - name: Secret scan (gitleaks 8.30.1, sha256-pinned)
        shell: bash
        env:
          GL_VERSION: "8.30.1"
          GL_SHA256: "551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb"
          EVENT_NAME: ${{ github.event_name }}
          PR_BASE_SHA: ${{ github.event.pull_request.base.sha }}
          PR_HEAD_SHA: ${{ github.event.pull_request.head.sha }}
          PUSH_BEFORE: ${{ github.event.before }}
          PUSH_AFTER: ${{ github.event.after }}
        run: |
          set -euo pipefail
          unset GITLEAKS_CONFIG GITLEAKS_CONFIG_TOML

          # 1. Fetch and verify the pinned binary (never executed before the hash check)
          tgz="gitleaks_${GL_VERSION}_linux_x64.tar.gz"
          dl="$RUNNER_TEMP/gitleaks-dl"; bin="$RUNNER_TEMP/gitleaks-bin"
          mkdir -p "$dl" "$bin"
          curl --fail --silent --show-error --location \
               --proto '=https' --proto-redir '=https' --tlsv1.2 \
               --retry 3 --max-time 120 -o "$dl/$tgz" \
               "https://github.com/gitleaks/gitleaks/releases/download/v${GL_VERSION}/${tgz}"
          echo "${GL_SHA256}  $dl/$tgz" | sha256sum --check --strict -
          tar -xzf "$dl/$tgz" -C "$bin" --no-same-owner gitleaks
          GL="$bin/gitleaks"
          test "$("$GL" version)" = "$GL_VERSION"

          # 2. The scanned tree may not weaken the scan
          for f in .gitleaks.toml .gitleaksignore; do
            if [ -e "$f" ]; then echo "::error::$f is not allowed (it would suppress findings)"; exit 1; fi
          done

          # 3. Commit range
          zero=0000000000000000000000000000000000000000
          case "$EVENT_NAME" in
            pull_request)
              head="$PR_HEAD_SHA"
              git cat-file -e "${PR_BASE_SHA}^{commit}"
              range="${PR_BASE_SHA}..${PR_HEAD_SHA}" ;;
            push)
              head="$PUSH_AFTER"
              if [ "$PUSH_AFTER" = "$zero" ]; then echo "ref deleted: nothing to scan"; exit 0; fi
              if [ "$PUSH_BEFORE" = "$zero" ] || ! git cat-file -e "${PUSH_BEFORE}^{commit}" 2>/dev/null; then
                range="$PUSH_AFTER"      # new ref, or old tip not fetched: scan all history reachable from the new tip
              else
                range="${PUSH_BEFORE}..${PUSH_AFTER}"
              fi ;;
            *) echo "::error::unsupported event: $EVENT_NAME"; exit 1 ;;
          esac
          git cat-file -e "${head}^{commit}"
          n=$(git rev-list --count "$range")
          echo "scan range: $range ($n commit(s))"
          if [ "$n" -lt 1 ]; then echo "::error::empty commit range"; exit 1; fi

          # 4. Scan (redacted; the report stays on the runner)
          log="$RUNNER_TEMP/gitleaks.log"; rep="$RUNNER_TEMP/gitleaks-report.json"
          set +e
          "$GL" git . --log-opts="$range" \
            --exit-code 3 --redact --ignore-gitleaks-allow \
            --no-banner --no-color --log-level info \
            --report-format json --report-path "$rep" 2> "$log"
          rc=$?
          set -e
          sed 's/\x1b\[[0-9;]*m//g' "$log" > "$log.plain"
          cat "$log.plain"

          # 5. Fail closed
          if [ "$rc" -eq 3 ]; then
            echo "::error::gitleaks found secrets (values redacted)"
            jq -r '.[] | "\(.RuleID)  \(.File):\(.StartLine)  commit \(.Commit[0:12])"' "$rep"
            exit 1
          fi
          if grep -Eq '^[^ ]+ (ERR|FTL|PNC) ' "$log.plain"; then
            echo "::error::gitleaks logged an error; scan treated as failed (upstream #1981/#2129: git errors exit 0)"
            exit 1
          fi
          if [ "$rc" -ne 0 ]; then echo "::error::gitleaks exited $rc"; exit 1; fi
          grep -q 'no leaks found' "$log.plain" || { echo "::error::no completion line from gitleaks"; exit 1; }
          if grep -q 'partial scan' "$log.plain"; then echo "::error::partial scan"; exit 1; fi
          echo "secret scan clean: $n commit(s) in $range"
```

How the ranges behave:

- **pull_request:** `base.sha..head.sha`. These are the PR's own commits, merges of main into the branch included.
- **push:** `before..after`.
  - On a new branch or tag (`before` is all zeros), or when `before` was not fetched (after a force-push), it scans everything reachable from `after`. That is a superset, so it is safe.
  - On a deletion it exits 0.
  - When `after` is an ancestor of `before` (a branch rewound), the range is empty and the job fails closed.

The ubuntu-24.04 image ships git 2.56.1, jq 1.7 and coreutils 9.4 (actions/runner-images `images/ubuntu/Ubuntu2404-Readme.md`, lines 79, 83 and 267). <!-- allow-line-number: location in the reviewed upstream revision -->

Residual limits, which the lead should state in the PR:

- **Merge commits.** `git log -p` shows no diff for a merge commit, so content added *only* in a merge's conflict resolution is not scanned.
  - A possible hardening is `--log-opts="--diff-merges=first-parent $range"`. It is untested here and needs its own positive control before adoption.
- **A malicious fork PR** can edit this workflow in its own merge ref and make `check` pass. The scan protects against honest mistakes. Changes to `.github/**` need human review.
- **Exposure has already happened.** On a public repo the scan detects after the commit is public; it does not prevent exposure. The preventive control is the local pre-push scan with the same binary.
- **The default rules miss things.** Secrets that do not match a default rule are not caught.

Optional variant: move steps 3 to 5 into a repo script (for example `scripts/ci/secret-scan.sh <gitleaks-path> <range>`), so that the negative control below runs the identical code locally.

## 6. Negative controls (local, on a never-pushed probe branch)

**Test string:** `<the fixture key at that line>`. Where it comes from:

- It is gitleaks' own test fixture at both tags: testdata/repos/small/api/ignoreCommit.go:20, testdata/repos/nogit/main.go:20, and testdata/archives/files/api.go:20 at v8.30.1. <!-- allow-line-number: location in the reviewed upstream revision -->
- The expected scan output lists it as a finding (testdata/expected/git/small.txt:15, `aws_token := "<the fixture key at that line>"`). <!-- allow-line-number: location in the reviewed upstream revision -->

Why it is caught by the default `aws-access-token` rule in both versions:

- It matches v8.30.1's `\b((?:A3T[A-Z0-9]|AKIA|ASIA|ABIA|ACCA)[A-Z2-7]{16})\b` (config/gitleaks.toml:208). <!-- allow-line-number: location in the reviewed upstream revision -->
- Its Shannon entropy is 3.084, above the rule's floor of 3.
- It does not end in `EXAMPLE`.
- Do **not** use `<the AWS documentation example key>`. v8.30.1 allowlists `.+EXAMPLE$` (config/gitleaks.toml:217-220), and the rule's own false-positive list names it a placeholder (cmd/generate/config/rules/aws.go:43). <!-- allow-line-number: location in the reviewed upstream revision -->

**Where to run.** Use a throwaway repository, not the real one, and never push it.

- Run the linux_x64 binary verified above in a Linux container, or the darwin_arm64 build after checking `b40ab0ae…cc6a5` with `shasum -a 256 -c`.
- Run the section 5 logic with `EVENT_NAME=pull_request`, `PR_BASE_SHA=<base commit>` and `PR_HEAD_SHA=<probe commit>`, and set `RUNNER_TEMP` to a temporary directory.

Setup: a repo with one commit on `main`, then branch `probe-never-push` with one commit adding `probe.txt` that contains `aws_access_key_id = "<the fixture key at that line>"`.

| # | Change | Expected result |
|---|---|---|
| A | Plant the string (positive detection). | gitleaks exits 3. The wrapper prints `aws-access-token  probe.txt:1  commit <sha>` and exits 1. The log shows the value as `REDACTED`. |
| B | Append `# gitleaks:allow` to that line. | Still a finding, exit 1 (because of `--ignore-gitleaks-allow`). |
| C | Commit an empty `.gitleaksignore`. | The wrapper fails at step 2 before scanning. |
| D | Error path: call the binary directly with `--log-opts="deadbeef..HEAD"`. | **Upstream bug:** exit 0, an `ERR [git] fatal: …` line and `no leaks found`. This proves the bug is real on this build. The wrapper's step 3 (`rev-list`) fails, and its step 5 `ERR` grep also fails on that log. |
| E | Clean control: a probe commit with harmless text only. | Exit 0, `no leaks found`, and the wrapper passes. This proves the guard does not always fail. |

Only A to E together show that the step catches secrets, catches errors and refuses suppressions. Record each exit code and output line in the PR's Work record.

## Sources

- **GitHub REST, checked 2026-11-30:**
  - `repos/gitleaks/gitleaks`, plus its `/releases/latest`, `/releases?per_page=100`, `/releases/tags/v8.18.4|v8.19.0|v8.21.0|v8.25.0|v8.27.0|v8.28.0|v8.29.0|v8.30.0|v8.30.1`, `/contributors`, `/security-advisories`, `/attestations/sha256:…` (404 for both tarballs), `/compare/v8.30.1...master`, `/commits/1207d58159`, and issues #1450, #1464, #1981, #2129 and PRs #1461, #1872, #2040, #2203.
  - `advisories?ecosystem=go&affects=…`.
  - `actions/runner-images` Ubuntu2404-Readme.md.
- **Go vulnerability DB:** `https://vuln.go.dev/index/modules.json` and `https://vuln.go.dev/vulndb.zip`, matched with a local data-only script, `python3 -I`.
- **Source at the tags:**
  - `cmd/{root,detect,git,diagnostics,version}.go`, `sources/{git,file,common}.go`, `detect/{detect,git}.go`, `report/{finding,template}.go` and `logging/log.go`.
  - `config/gitleaks.toml`, `.goreleaser.yml`, `.github/workflows/release.yml`, `go.mod`, `LICENSE`, and `testdata/`.
- **Release downloads:** `https://github.com/gitleaks/gitleaks/releases/download/v{8.18.4,8.30.1}/…`.
- **Code search:** cashapp/hermit-packages `gitleaks.hcl` (8.18.4 hash) and Tencent/LoopForge `scripts/scan-secrets.sh` (8.30.1 hash).

## TL;DR

- **Approve v8.30.1** (linux_x64 sha256 `551f6fc8…70eb`), but only inside the fail-closed wrapper in section 5.
- Both 8.18.4 and 8.30.1 exit 0 with "no leaks found" when `git log` fails (upstream #1450, and #1981/#2129, which are still open). The releases are unsigned, so the sha256 pin is the only integrity control.
- v8.30.1 has 49 more rules, a newer toolchain and later hardening fixes, and makes no network calls when scanning. Upstream is in maintenance mode (security fixes only). Run negative controls A to E before relying on it.
