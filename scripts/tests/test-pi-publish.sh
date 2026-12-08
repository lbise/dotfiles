#!/usr/bin/env bash
# Exercise publication without building a bundle or touching the corporate share.
set -Eeuo pipefail
ROOT=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
source <(python3 - "$ROOT/scripts/pi_package.sh" <<'PY'
import sys
from pathlib import Path
text = Path(sys.argv[1]).read_text()
print(text[text.index('publish_archive() {'):text.index('\nparse_args() {')])
PY
)
log() { :; }
error() { echo "$*" >&2; exit 1; }
PUBLISH=true
POOL_DIR="$TMP/pool"
mkdir -p "$POOL_DIR" "$TMP/output"
PACKAGE_NAME=pi-v1-node22-offline-test.tar.gz
PACKAGE_OUTPUT_PATH="$TMP/output/$PACKAGE_NAME"
printf 'complete archive\n' > "$PACKAGE_OUTPUT_PATH"
printf 'old archive\n' > "$POOL_DIR/pi-v0-node22-offline-old.tar.gz"
# Copy must never target a filename the updater's archive glob can discover.
cp() {
    [[ "${!#}" != *.tar.gz ]] || { echo 'copy exposed an incomplete archive' >&2; exit 1; }
    command cp "$@"
}
publish_archive
[[ -f "$POOL_DIR/$PACKAGE_NAME" && ! -e "$TMP/output/$PACKAGE_NAME" ]]
[[ ! -e "$POOL_DIR/pi-v0-node22-offline-old.tar.gz" ]]
[[ $(<"$POOL_DIR/$PACKAGE_NAME") == 'complete archive' ]]
# A failed transfer must preserve the local bundle and never publish a new one.
PACKAGE_NAME=pi-v2-node22-offline-test.tar.gz
PACKAGE_OUTPUT_PATH="$TMP/output/$PACKAGE_NAME"
printf 'new local archive\n' > "$PACKAGE_OUTPUT_PATH"
cp() { return 1; }
if (publish_archive) 2>/dev/null; then
    echo 'failed copy unexpectedly succeeded' >&2; exit 1
fi
[[ -f "$PACKAGE_OUTPUT_PATH" && ! -e "$POOL_DIR/$PACKAGE_NAME" ]]
printf 'PASS: Pi publication is atomic and failed copies preserve the source\n'
