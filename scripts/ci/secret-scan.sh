#!/usr/bin/env bash
# V-5 (D52): scan one commit range for secrets with a verified gitleaks binary, and fail closed.
# Usage: scripts/ci/secret-scan.sh <gitleaks binary> <range> <temp dir>
# The CI step downloads gitleaks 8.30.1, checks its sha256 and works out the range; this script is the part
# the lead's negative controls ran byte for byte (docs/security/gitleaks-review.md, controls A-E).
# Fail closed because gitleaks exits 0 with "no leaks found" when git itself fails (upstream #1981, #2129).
set -euo pipefail

gl="$1"
range="$2"
tmp="$3"

# The scanned tree may not weaken the scan: gitleaks always reads these from the directory it scans.
for f in .gitleaks.toml .gitleaksignore; do
  if [ -e "$f" ]; then echo "::error::$f is not allowed (it would suppress findings)"; exit 1; fi
done

# The range must name real commits, and at least one: an empty or broken range scans nothing.
n=$(git rev-list --count "$range")
echo "scan range: $range ($n commit(s))"
if [ "$n" -lt 1 ]; then echo "::error::empty commit range"; exit 1; fi

log="$tmp/gitleaks.log"
report="$tmp/gitleaks-report.json"
# Redacted: this repository's CI logs are public.
set +e
# git decides which files are binary from attributes (a `-diff` or `binary` line in .gitattributes), and
# gitleaks skips binary files without a word (review P1-1): attributes come from the empty tree, user and
# system git config are not read, and --text shows every file's content.
env -u GITLEAKS_CONFIG -u GITLEAKS_CONFIG_TOML \
  GIT_ATTR_SOURCE=4b825dc642cb6eb9a060e54bf8d69288fbee4904 GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 \
  "$gl" git . --log-opts="--text $range" \
  --exit-code 3 --redact --ignore-gitleaks-allow \
  --no-banner --no-color --log-level info \
  --report-format json --report-path "$report" 2> "$log"
rc=$?
set -e
sed 's/\x1b\[[0-9;]*m//g' "$log" > "$log.plain"
cat "$log.plain"

if [ "$rc" -eq 3 ]; then
  echo "::error::gitleaks found secrets (values redacted)"
  jq -r '.[] | "\(.RuleID)  \(.File):\(.StartLine)  commit \(.Commit[0:12])"' "$report"
  exit 1
fi
if grep -Eq '^[^ ]+ (ERR|FTL|PNC) ' "$log.plain"; then
  echo "::error::gitleaks logged an error; the scan counts as failed"
  exit 1
fi
if [ "$rc" -ne 0 ]; then echo "::error::gitleaks exited $rc"; exit 1; fi
grep -q 'no leaks found' "$log.plain" || { echo "::error::no completion line from gitleaks"; exit 1; }
if grep -q 'partial scan' "$log.plain"; then echo "::error::partial scan"; exit 1; fi
echo "secret scan clean: $n commit(s) in $range"
