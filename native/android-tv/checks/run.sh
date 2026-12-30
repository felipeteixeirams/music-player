#!/usr/bin/env bash
# Static checks and the unit tests of NavigationPolicy and LoadState (JDK only), and the signing tests, which also need
# apksigner, aapt2 and an android.jar (the CI runner has them; elsewhere they are skipped with a SKIP line).
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
status=0
python3 -I "$here/check.py" || status=1
python3 -I "$here/signing_test.py" || status=1
javac -d "$out" "$here/../app/src/main/java/app/aurastream/tv/NavigationPolicy.java" "$here/NavigationPolicyTest.java" \
  && java -cp "$out" NavigationPolicyTest || status=1
javac -d "$out" "$here/../app/src/main/java/app/aurastream/tv/LoadState.java" "$here/LoadStateTest.java" \
  && java -cp "$out" LoadStateTest || status=1
exit $status
