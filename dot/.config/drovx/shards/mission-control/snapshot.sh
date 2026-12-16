#!/usr/bin/env bash
# Run on the desktop. Opt into an SSH source with an existing OpenSSH alias.
set -euo pipefail
host=${DROVX_FACTORY_HOST:-}
config="$HOME/.config/drovx/mission-control-host"
if [[ -z "$host" && -f "$config" ]]; then
    host=$(<"$config")
fi
if [[ -n "$host" ]]; then
    [[ $host =~ ^[a-zA-Z0-9_][a-zA-Z0-9_.@-]*$ ]] || { echo 'Expected an SSH alias.' >&2; exit 1; }
    exec ssh -n -o BatchMode=yes -o ConnectTimeout=4 -o StrictHostKeyChecking=yes -- "$host" \
        'cd "$HOME/gitrepo/drovx" && "$HOME/.scripts/factory-status" --json'
fi
cd "$HOME/gitrepo/drovx" || { echo 'Set DROVX_FACTORY_HOST to the SSH host running Flight Control.' >&2; exit 1; }
exec "$HOME/.scripts/factory-status" --json
