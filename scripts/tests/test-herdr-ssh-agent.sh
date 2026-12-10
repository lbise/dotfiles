#!/usr/bin/env bash
# Verify that Herdr's SSH bridge refreshes the remote stable agent socket.
set -Eeuo pipefail

ROOT=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
TMP_DIR=$(mktemp -d)
agent_pid=
cleanup() {
    [[ -z $agent_pid ]] || kill "$agent_pid" 2>/dev/null || true
    rm -rf "$TMP_DIR"
}
trap cleanup EXIT

remote_home="$TMP_DIR/home"
fake_ssh="$TMP_DIR/ssh"
fake_bin="$TMP_DIR/bin"
agent_sock="$TMP_DIR/agent.sock"
socklink_dir="$TMP_DIR/socklink"
real_ssh_add=$(command -v ssh-add)
mkdir -p "$remote_home/.local/bin" "$remote_home/.scripts" "$socklink_dir" "$fake_bin"
cat > "$fake_bin/ssh-add" <<'EOF'
#!/usr/bin/env bash
if [[ -n "${TEST_HUNG_AGENT_SOCK:-}" && $(readlink -f "$SSH_AUTH_SOCK") == "$TEST_HUNG_AGENT_SOCK" ]]; then
    exec sleep 10
fi
exec "$TEST_REAL_SSH_ADD" "$@"
EOF
chmod +x "$fake_bin/ssh-add"
cat > "$fake_bin/pgrep" <<'EOF'
#!/usr/bin/env bash
[[ -z "${TEST_HERDR_CORE_PID:-}" ]] && exit 1
printf '%s\n' "$TEST_HERDR_CORE_PID"
EOF
chmod +x "$fake_bin/pgrep"
ln -s "$ROOT/scripts/herdr-socklink.sh" "$remote_home/.scripts/herdr-socklink.sh"

agent_pid=$(ssh-agent -a "$agent_sock" -s | awk -F '[=;]' '/SSH_AGENT_PID/ { print $2 }')
ssh-keygen -q -t ed25519 -N '' -f "$TMP_DIR/test-key"
SSH_AUTH_SOCK="$agent_sock" ssh-add "$TMP_DIR/test-key" >/dev/null 2>&1

# The real failure starts with this link resolving to an expired forwarded
# socket from an older SSH connection.
ln -s "$TMP_DIR/stale-agent.sock" "$socklink_dir/herdr"

cat > "$remote_home/.local/bin/herdr" <<'EOF'
#!/usr/bin/env bash
set -Eeuo pipefail
[[ $1 == remote-client-bridge ]]
link=$("$HOME/.scripts/herdr-socklink.sh" show)
[[ -S $link ]]
[[ $(readlink "$link") == "$SSH_AUTH_SOCK" ]]
SSH_AUTH_SOCK=$link ssh-add -l >/dev/null
printf 'bridge-agent=usable\n'
EOF
chmod +x "$remote_home/.local/bin/herdr"

cat > "$fake_ssh" <<'EOF'
#!/usr/bin/env bash
set -Eeuo pipefail
remote_command=${!#}
HOME=$TEST_REMOTE_HOME \
SSH_AUTH_SOCK=$TEST_AGENT_SOCK \
DISPLAY=$TEST_DISPLAY \
SOCKLINK_DIR=$TEST_SOCKLINK_DIR \
bash -c "$remote_command"
EOF
chmod +x "$fake_ssh"

output=$(
    env -u WAYLAND_DISPLAY -u XAUTHORITY \
    HERDR_REAL_SSH="$fake_ssh" \
    TEST_REMOTE_HOME="$remote_home" \
    TEST_AGENT_SOCK="$agent_sock" \
    TEST_DISPLAY="localhost:42.0" \
    TEST_SOCKLINK_DIR="$socklink_dir" \
    "$ROOT/scripts/herdr-ssh-bin/ssh" machine \
    'exec "$HOME/.local/bin/herdr" remote-client-bridge --idle-timeout-v1'
)
[[ $output == bridge-agent=usable ]]

# The same bridge refresh must publish connection-specific display variables
# for shells that outlive the SSH connection which started the Herdr server.
environment_file="$remote_home/.config/herdr/client-environment.sh"
(
    unset DISPLAY WAYLAND_DISPLAY XAUTHORITY
    source "$environment_file"
    [[ $DISPLAY == localhost:42.0 ]]
    [[ ! -v WAYLAND_DISPLAY ]]
    [[ ! -v XAUTHORITY ]]
)

# ~/.ssh/rc must keep responsive links, and repair dead or unresponsive ones,
# preferring the agent of the Herdr GUI connection over its own.
other_sock="$TMP_DIR/other-agent.sock"
other_pid=$(ssh-agent -a "$other_sock" -s | awk -F '[=;]' '/SSH_AGENT_PID/ { print $2 }')
gui_sock="$TMP_DIR/gui-agent.sock"
gui_agent_pid=$(ssh-agent -a "$gui_sock" -s | awk -F '[=;]' '/SSH_AGENT_PID/ { print $2 }')
run_rc() {
    HOME="$remote_home" SOCKLINK_DIR="$socklink_dir" SSH_AUTH_SOCK="$other_sock" \
        PATH="$fake_bin:$PATH" TEST_REAL_SSH_ADD="$real_ssh_add" \
        TEST_HUNG_AGENT_SOCK="${TEST_HUNG_AGENT_SOCK:-}" \
        TEST_HERDR_CORE_PID="${TEST_HERDR_CORE_PID:-}" sh "$ROOT/dot/.ssh/rc"
}
run_rc
[[ $(readlink "$socklink_dir/herdr") == "$agent_sock" ]]
ln -sfn "$TMP_DIR/stale-agent.sock" "$socklink_dir/herdr"
run_rc
[[ $(readlink "$socklink_dir/herdr") == "$other_sock" ]]

# Fake GUI bridge: process named herdr-core with a "connect" argument.
cp "$(command -v bash)" "$TMP_DIR/herdr-core"
SSH_AUTH_SOCK="$gui_sock" "$TMP_DIR/herdr-core" -c 'sleep 30; :' connect &
gui_pid=$!
sleep 0.2
ln -sfn "$TMP_DIR/stale-agent.sock" "$socklink_dir/herdr"
TEST_HERDR_CORE_PID="$gui_pid" run_rc
[[ $(readlink "$socklink_dir/herdr") == "$gui_sock" ]]
ln -sfn "$other_sock" "$socklink_dir/herdr"
TEST_HERDR_CORE_PID="$gui_pid" TEST_HUNG_AGENT_SOCK="$other_sock" run_rc
[[ $(readlink "$socklink_dir/herdr") == "$gui_sock" ]]
kill "$gui_pid" "$gui_agent_pid" "$other_pid"
