#!/usr/bin/env bash
# On the desktop. Only fixed commands cross the SSH shell; replies go over stdin.
set -euo pipefail
host=${DROVX_FACTORY_HOST:-}
config="$HOME/.config/drovx/mission-control-host"
if [[ -z "$host" && -f "$config" ]]; then
    host=$(<"$config")
fi
if [[ -n "$host" ]]; then
    [[ $host =~ ^[a-zA-Z0-9_][a-zA-Z0-9_.@-]*$ ]] || { echo 'Expected an SSH alias.' >&2; exit 1; }
    remote=(ssh -T -o BatchMode=yes -o ConnectTimeout=4 -o StrictHostKeyChecking=yes -- "$host")
else
    cd "$HOME/gitrepo/drovx" || { echo 'Set DROVX_FACTORY_HOST to the SSH host running Flight Control.' >&2; exit 1; }
fi

if (( $# == 0 )); then
    if [[ -n "$host" ]]; then
        exec "${remote[@]}" 'cd "$HOME/gitrepo/drovx" && "$HOME/.scripts/factory-status" --json' </dev/null
    fi
    exec "$HOME/.scripts/factory-status" --json
fi

[[ $# == 2 && $1 == respond ]] || exit 2
if [[ -n "$host" ]]; then
    exec "${remote[@]}" 'cd "$HOME/gitrepo/drovx" && "$HOME/.scripts/factory-respond"' <<<"$2"
fi
exec "$HOME/.scripts/factory-respond" <<<"$2"
