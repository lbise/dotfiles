#!/usr/bin/env bash
# Exercise the dotfiles command through its public CLI.
set -Eeuo pipefail

ROOT=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
DOTFILES_BIN="$ROOT/scripts/dotfiles"
DOTFILES_FLEET_BIN="$ROOT/scripts/dotfiles-fleet"
KEYS_PUSH_BIN="$ROOT/scripts/keys-push"
TMP_DIR=$(mktemp -d)
trap 'rm -rf "$TMP_DIR"' EXIT

fail() {
    echo "FAIL: $*" >&2
    exit 1
}

assert_file_contains() {
    local file=$1
    local expected=$2
    [[ -f "$file" ]] || fail "$file does not exist"
    grep -Fxq "$expected" "$file" || fail "$file does not contain: $expected"
}

create_sync_fixture() {
    local seed="$TMP_DIR/seed"
    local remote="$TMP_DIR/remote.git"
    local checkout="$TMP_DIR/checkout"

    git init -q --bare "$remote"
    git init -q "$seed"
    git -C "$seed" config user.email test@example.com
    git -C "$seed" config user.name Test
    mkdir -p "$seed/install/apply.d"
    cat > "$seed/install/apply.d/10-record.sh" <<'SCRIPT'
#!/usr/bin/env bash
set -Eeuo pipefail
printf '%s\n' "$(git rev-parse HEAD)" >> "$HOME/applied-heads"
SCRIPT
    chmod +x "$seed/install/apply.d/10-record.sh"
    git -C "$seed" add .
    git -C "$seed" commit -qm initial
    git -C "$seed" branch -M main
    git -C "$seed" remote add origin "$remote"
    git -C "$seed" push -q -u origin main
    git --git-dir="$remote" symbolic-ref HEAD refs/heads/main
    git clone -q "$remote" "$checkout"

    printf 'changed\n' > "$seed/change"
    git -C "$seed" add change
    git -C "$seed" commit -qm change
    git -C "$seed" push -q

    printf '%s\n' "$checkout"
}

# A sync pulls fast-forward changes, runs apply hooks, and records the applied commit.
test_sync_pulls_and_applies_once() {
    local checkout home expected
    checkout=$(create_sync_fixture)
    home="$TMP_DIR/home"
    mkdir -p "$home"
    expected=$(git --git-dir="$TMP_DIR/remote.git" rev-parse main)

    HOME="$home" DOTFILES_DIR="$checkout" "$DOTFILES_BIN" sync >/dev/null

    [[ $(git -C "$checkout" rev-parse HEAD) == "$expected" ]] || fail "sync did not pull the latest commit"
    assert_file_contains "$home/applied-heads" "$expected"
    assert_file_contains "$home/.local/state/dotfiles/applied-head" "$expected"

    HOME="$home" DOTFILES_DIR="$checkout" "$DOTFILES_BIN" sync >/dev/null
    [[ $(wc -l < "$home/applied-heads") == 1 ]] || fail "sync reapplied an already applied commit"
}

# Pi's own rewrite of its settings is kept aside and reset; any other change still blocks the sync.
test_sync_resets_pi_settings_only() {
    local seed="$TMP_DIR/pi-seed" remote="$TMP_DIR/pi-remote.git" checkout="$TMP_DIR/pi-checkout" home="$TMP_DIR/pi-home"
    local settings="dot/.pi/agent/settings.remote.json"
    git init -q --bare "$remote"
    git init -q "$seed"
    git -C "$seed" config user.email test@example.com
    git -C "$seed" config user.name Test
    mkdir -p "$seed/dot/.pi/agent" "$home"
    printf '{}\n' > "$seed/$settings"
    printf 'a\n' > "$seed/other"
    git -C "$seed" add .
    git -C "$seed" commit -qm initial
    git -C "$seed" branch -M main
    git -C "$seed" remote add origin "$remote"
    git -C "$seed" push -q -u origin main
    git --git-dir="$remote" symbolic-ref HEAD refs/heads/main
    git clone -q "$remote" "$checkout"
    printf 'b\n' > "$seed/change"
    git -C "$seed" add change
    git -C "$seed" commit -qm change
    git -C "$seed" push -q

    printf '{"lastChangelogVersion": "1.6.0"}\n' > "$checkout/$settings"
    printf 'b\n' > "$checkout/other"
    ! HOME="$home" DOTFILES_DIR="$checkout" "$DOTFILES_BIN" sync >/dev/null 2>&1 || fail "sync went on with another local change"
    assert_file_contains "$checkout/$settings" '{"lastChangelogVersion": "1.6.0"}'

    git -C "$checkout" checkout -q -- other
    HOME="$home" DOTFILES_DIR="$checkout" "$DOTFILES_BIN" sync >/dev/null
    [[ -f "$checkout/change" ]] || fail "sync did not pull once only Pi's settings changed"
    assert_file_contains "$checkout/$settings" '{}'
    assert_file_contains "$(ls "$home"/.local/state/dotfiles/settings.remote.json.*)" '{"lastChangelogVersion": "1.6.0"}'
}

# The default app update runs version-aware tools and skips interactive installers.
test_apps_default_skips_maintenance() {
    local repo="$TMP_DIR/apps-repo"
    local log="$TMP_DIR/apps.log"
    local app
    mkdir -p "$repo/install/apps"
    cp "$ROOT/install/apps/update_apps.sh" "$repo/install/apps/update_apps.sh"

    for app in delta eza fd fzf herdr nvim opencode ripgrep tmux win32yank zsh; do
        cat > "$repo/install/apps/$app.sh" <<SCRIPT
#!/usr/bin/env bash
printf '%s\\n' '$app' >> '$log'
SCRIPT
        chmod +x "$repo/install/apps/$app.sh"
    done

    DOTFILES_DIR="$repo" "$DOTFILES_BIN" apps >/dev/null

    for app in delta eza fd fzf herdr nvim ripgrep tmux win32yank; do
        assert_file_contains "$log" "$app"
    done
    ! grep -Fxq opencode "$log" || fail "default apps update ran opencode"
    ! grep -Fxq zsh "$log" || fail "default apps update ran zsh"

    : > "$log"
    DOTFILES_DIR="$repo" "$DOTFILES_BIN" apps herdr fzf >/dev/null
    [[ $(wc -l < "$log") == 2 ]] || fail "named app update ran an unexpected number of installers"
    [[ $(head -n1 "$log") == herdr ]] || fail "named app update did not preserve argument order"
    [[ $(tail -n1 "$log") == fzf ]] || fail "named app update did not run fzf"
}

# A full update syncs configuration before checking user applications.
test_update_syncs_before_apps() {
    local seed="$TMP_DIR/update-seed"
    local remote="$TMP_DIR/update-remote.git"
    local checkout="$TMP_DIR/update-checkout"
    local home="$TMP_DIR/update-home"
    local expected

    git init -q --bare "$remote"
    git init -q "$seed"
    git -C "$seed" config user.email test@example.com
    git -C "$seed" config user.name Test
    mkdir -p "$seed/install/apply.d" "$seed/install/apps" "$home"
    cat > "$seed/install/apply.d/10-record.sh" <<'SCRIPT'
#!/usr/bin/env bash
set -Eeuo pipefail
printf 'apply:%s\n' "$(git rev-parse HEAD)" >> "$HOME/update-order"
SCRIPT
    cat > "$seed/install/apps/update_apps.sh" <<'SCRIPT'
#!/usr/bin/env bash
set -Eeuo pipefail
printf 'apps:%s\n' "$(git -C "$DOTFILES_DIR" rev-parse HEAD)" >> "$HOME/update-order"
SCRIPT
    chmod +x "$seed/install/apply.d/10-record.sh" "$seed/install/apps/update_apps.sh"
    git -C "$seed" add .
    git -C "$seed" commit -qm initial
    git -C "$seed" branch -M main
    git -C "$seed" remote add origin "$remote"
    git -C "$seed" push -q -u origin main
    git --git-dir="$remote" symbolic-ref HEAD refs/heads/main
    git clone -q "$remote" "$checkout"

    printf 'changed\n' > "$seed/change"
    git -C "$seed" add change
    git -C "$seed" commit -qm change
    git -C "$seed" push -q
    expected=$(git -C "$seed" rev-parse HEAD)

    HOME="$home" DOTFILES_DIR="$checkout" "$DOTFILES_BIN" update >/dev/null

    [[ $(head -n1 "$home/update-order") == "apply:$expected" ]] || fail "update did not apply the pulled commit first"
    [[ $(tail -n1 "$home/update-order") == "apps:$expected" ]] || fail "update did not update apps after sync"
}

# System updates are explicit and reconcile declared packages after upgrading.
test_system_updates_ubuntu_packages() {
    local repo="$TMP_DIR/system-repo"
    local fake_bin="$TMP_DIR/system-bin"
    local log="$TMP_DIR/system.log"
    mkdir -p "$repo/install" "$fake_bin"

    cat > "$fake_bin/sudo" <<'SCRIPT'
#!/usr/bin/env bash
set -Eeuo pipefail
exec "$@"
SCRIPT
    cat > "$fake_bin/apt-get" <<SCRIPT
#!/usr/bin/env bash
printf 'apt-get:%s\\n' "\$*" >> '$log'
SCRIPT
    cat > "$repo/install/packages_ubuntu.sh" <<SCRIPT
#!/usr/bin/env bash
printf '%s\\n' packages-ubuntu >> '$log'
SCRIPT
    chmod +x "$fake_bin/sudo" "$fake_bin/apt-get" "$repo/install/packages_ubuntu.sh"

    PATH="$fake_bin:$PATH" DOTFILES_OS_ID=ubuntu DOTFILES_DIR="$repo" "$DOTFILES_BIN" system >/dev/null

    [[ $(sed -n '1p' "$log") == "apt-get:update" ]] || fail "system did not refresh apt first"
    [[ $(sed -n '2p' "$log") == "apt-get:upgrade -y" ]] || fail "system did not upgrade apt packages"
    [[ $(sed -n '3p' "$log") == "packages-ubuntu" ]] || fail "system did not reconcile Ubuntu packages"
}

# Bootstrap delegates to the complete installer.
test_bootstrap_runs_full_installer() {
    local repo="$TMP_DIR/bootstrap-repo"
    local log="$TMP_DIR/bootstrap.log"
    mkdir -p "$repo"
    cat > "$repo/install.sh" <<SCRIPT
#!/usr/bin/env bash
printf '%s\\n' ran > '$log'
SCRIPT
    chmod +x "$repo/install.sh"

    DOTFILES_DIR="$repo" "$DOTFILES_BIN" bootstrap >/dev/null

    assert_file_contains "$log" ran
}

# Setup runs the one-time Arch script and refuses other systems.
test_setup_runs_arch_setup_only_on_arch() {
    local repo="$TMP_DIR/setup-repo"
    local log="$TMP_DIR/setup.log"
    mkdir -p "$repo/install"
    cat > "$repo/install/setup_arch.sh" <<SCRIPT
#!/usr/bin/env bash
printf '%s\\n' ran >> '$log'
SCRIPT
    chmod +x "$repo/install/setup_arch.sh"

    DOTFILES_OS_ID=arch DOTFILES_DIR="$repo" "$DOTFILES_BIN" setup >/dev/null
    assert_file_contains "$log" ran

    if DOTFILES_OS_ID=ubuntu DOTFILES_DIR="$repo" "$DOTFILES_BIN" setup >/dev/null 2>&1; then
        fail "setup ran on Ubuntu"
    fi
    [[ $(wc -l < "$log") == 1 ]] || fail "setup ran the Arch script on Ubuntu"
}

# Fleet updates ignore comments and run the dotfiles command on each host,
# pulling first where the checkout predates that command.
test_fleet_updates_configured_hosts() {
    local fake_bin="$TMP_DIR/fleet-bin"
    local hosts="$TMP_DIR/hosts"
    local log="$TMP_DIR/fleet.log"
    local remotes="$TMP_DIR/fleet-remotes"
    local remote
    mkdir -p "$fake_bin"
    cat > "$hosts" <<'EOF'
# Personal machines
host-a

server@example.test
EOF
    # host-a has the dotfiles command; example.test has an old checkout without it.
    for remote in host-a example.test; do
        mkdir -p "$remotes/$remote/checkout/scripts"
        ln -s checkout/scripts "$remotes/$remote/.scripts"
    done
    printf '#!/bin/sh\necho "host-a $*" >> %q\n' "$log" > "$remotes/host-a/checkout/scripts/dotfiles"
    chmod +x "$remotes/host-a/checkout/scripts/dotfiles"
    cat > "$fake_bin/ssh" <<SCRIPT
#!/usr/bin/env bash
HOME='$remotes'/"\${1#*@}" sh -c "\$2"
SCRIPT
    # The pull adds the dotfiles command to the old checkout.
    cat > "$fake_bin/git" <<SCRIPT
#!/usr/bin/env bash
[[ "\$1 \$3 \$4" == '-C pull --ff-only' ]] || exit 1
printf '#!/bin/sh\\necho "pulled \$*" >> %q\\n' '$log' > "\$2/scripts/dotfiles"
chmod +x "\$2/scripts/dotfiles"
SCRIPT
    chmod +x "$fake_bin/ssh" "$fake_bin/git"

    PATH="$fake_bin:$PATH" DOTFILES_HOSTS="$hosts" "$DOTFILES_FLEET_BIN" update >/dev/null

    [[ $(cat "$log") == $'host-a update\npulled update' ]] || fail "fleet did not update both hosts, pulling the old checkout first"

    # A failing host is reported, but the remaining hosts still run.
    : > "$log"
    cat > "$fake_bin/ssh" <<SCRIPT
#!/usr/bin/env bash
printf '%s\\n' "\$1" >> '$log'
[[ "\$1" != host-a ]]
SCRIPT
    if PATH="$fake_bin:$PATH" DOTFILES_HOSTS="$hosts" "$DOTFILES_FLEET_BIN" update >/dev/null 2>&1; then
        fail "fleet succeeded although host-a failed"
    fi
    [[ $(wc -l < "$log") == 2 ]] || fail "fleet stopped at the failed host"
}

# add installs the key when key login fails, lists the host once and adds it to
# Herdr unless Herdr knows it; remove unlists it; list prints the hosts.
test_fleet_add_and_remove_hosts() {
    local fake_bin="$TMP_DIR/fleet-add-bin"
    local hosts="$TMP_DIR/fleet-add/hosts"
    local key_installed="$TMP_DIR/fleet-key-installed"
    local copy_log="$TMP_DIR/fleet-copy.log"
    local herdr_log="$TMP_DIR/fleet-herdr.log"
    mkdir -p "$fake_bin"
    # Key login works only after ssh-copy-id ran. The remote command prints the
    # destination's host part as its hostname.
    cat > "$fake_bin/ssh" <<SCRIPT
#!/usr/bin/env bash
[[ -e '$key_installed' ]] || exit 255
[[ \$# -eq 2 ]] && echo "\${1#*@}.corp"
exit 0
SCRIPT
    cat > "$fake_bin/ssh-copy-id" <<SCRIPT
#!/usr/bin/env bash
printf '%s\\n' "\$1" >> '$copy_log'
touch '$key_installed'
SCRIPT
    printf '#!/usr/bin/env bash\ntrue\n' > "$fake_bin/ssh.exe"
    # Herdr already knows host-a.
    cat > "$fake_bin/hc.exe" <<SCRIPT
#!/usr/bin/env bash
if [[ "\$2" == ls ]]; then echo '{"machines":[{"host":"HOST-A","name":"3-a"},{"host":"x","name":"12-x"},{"host":"y","name":"wsl"}]}'; else echo "\$*" >> '$herdr_log'; fi
SCRIPT
    chmod +x "$fake_bin/ssh" "$fake_bin/ssh-copy-id" "$fake_bin/ssh.exe" "$fake_bin/hc.exe"

    PATH="$fake_bin:$PATH" DOTFILES_HOSTS="$hosts" "$DOTFILES_FLEET_BIN" add host-a >/dev/null
    PATH="$fake_bin:$PATH" DOTFILES_HOSTS="$hosts" "$DOTFILES_FLEET_BIN" add host-a >/dev/null
    PATH="$fake_bin:$PATH" DOTFILES_HOSTS="$hosts" "$DOTFILES_FLEET_BIN" add user@host-b >/dev/null
    [[ $(cat "$copy_log") == host-a ]] || fail "add did not install the key exactly once"
    [[ $(cat "$hosts") == $'host-a\nuser@host-b' ]] || fail "add did not list each host once"
    [[ $(cat "$herdr_log") == 'machine add user@host-b --install --name 13-host-b' ]] || fail "add did not add only the new host to Herdr with the next number"
    PATH="$fake_bin:$PATH" DOTFILES_HOSTS="$hosts" "$DOTFILES_FLEET_BIN" add ch03wxboard7 >/dev/null
    PATH="$fake_bin:$PATH" DOTFILES_HOSTS="$hosts" "$DOTFILES_FLEET_BIN" add host-d --label mybox >/dev/null
    [[ $(sed -n '2p' "$herdr_log") == 'machine add ch03wxboard7 --install --name 13-board7' ]] || fail "add did not strip the ch03wx prefix"
    [[ $(sed -n '3p' "$herdr_log") == 'machine add host-d --install --name 13-mybox' ]] || fail "add did not use the given label"
    head -n 1 "$herdr_log" > "$herdr_log.tmp" && mv "$herdr_log.tmp" "$herdr_log"
    DOTFILES_HOSTS="$hosts" "$DOTFILES_FLEET_BIN" remove ch03wxboard7 >/dev/null
    DOTFILES_HOSTS="$hosts" "$DOTFILES_FLEET_BIN" remove host-d >/dev/null
    printf '  # comment\n\n' >> "$hosts"
    [[ $(DOTFILES_HOSTS="$hosts" "$DOTFILES_FLEET_BIN" list) == "$(printf '%-24s \n%-24s ' host-a user@host-b)" ]] || fail "list did not print the hosts"

    # A comment is stored after the host, shown by list, and replaced by adding again.
    PATH="$fake_bin:$PATH" DOTFILES_HOSTS="$hosts" "$DOTFILES_FLEET_BIN" add host-a 'Old #1' >/dev/null
    PATH="$fake_bin:$PATH" DOTFILES_HOSTS="$hosts" "$DOTFILES_FLEET_BIN" add host-a 'PEVB #16 Alice' >/dev/null
    [[ $(sed -n '1p' "$hosts") == 'host-a # PEVB #16 Alice' ]] || fail "add did not store the comment"
    [[ $(DOTFILES_HOSTS="$hosts" "$DOTFILES_FLEET_BIN" list | head -n 1) == "$(printf '%-24s %s' host-a 'PEVB #16 Alice')" ]] || fail "list did not show the comment"
    [[ $(cat "$herdr_log") == 'machine add user@host-b --install --name 13-host-b' ]] || fail "updating a comment re-added the host to Herdr"

    PATH="$fake_bin:$PATH" DOTFILES_HOSTS="$hosts" "$DOTFILES_FLEET_BIN" remove host-a >/dev/null
    [[ $(DOTFILES_HOSTS="$hosts" "$DOTFILES_FLEET_BIN" list | awk '{ print $1 }') == user@host-b ]] || fail "remove did not unlist host-a"
    if DOTFILES_HOSTS="$hosts" "$DOTFILES_FLEET_BIN" remove host-a >/dev/null 2>&1; then
        fail "remove accepted an unlisted host"
    fi

    rm "$key_installed"
    printf '#!/usr/bin/env bash\ntrue\n' > "$fake_bin/ssh-copy-id"
    if PATH="$fake_bin:$PATH" DOTFILES_HOSTS="$hosts" "$DOTFILES_FLEET_BIN" add host-c >/dev/null 2>&1; then
        fail "add accepted a host without working key login"
    fi
    [[ $(DOTFILES_HOSTS="$hosts" "$DOTFILES_FLEET_BIN" list | awk '{ print $1 }') == user@host-b ]] || fail "add listed a host without working key login"
    [[ $(wc -l < "$herdr_log") == 1 ]] || fail "add sent a host without working key login to Herdr"
}

# keys-push runs the real remote command per host, backing up and replacing ~/.keys owner-only.
test_keys_push_replaces_remote_keys() {
    local fake_bin="$TMP_DIR/keys-bin"
    local hosts="$TMP_DIR/keys-hosts"
    local local_home="$TMP_DIR/keys-local"
    local remotes="$TMP_DIR/keys-remotes"
    mkdir -p "$fake_bin" "$local_home" "$remotes/host-a" "$remotes/host-b"
    printf '# fleet\nhost-a\n\nhost-b\n' > "$hosts"
    echo 'export NEW=1' > "$local_home/.keys"
    echo 'export OLD=1' > "$remotes/host-a/.keys"
    chmod 644 "$remotes/host-a/.keys"
    cat > "$fake_bin/ssh" <<SCRIPT
#!/usr/bin/env bash
HOME='$remotes'/"\$1" sh -c "\$2"
SCRIPT
    chmod +x "$fake_bin/ssh"

    PATH="$fake_bin:$PATH" HOME="$local_home" DOTFILES_HOSTS="$hosts" "$KEYS_PUSH_BIN" >/dev/null

    local host
    for host in host-a host-b; do
        assert_file_contains "$remotes/$host/.keys" 'export NEW=1'
        [[ $(stat -c %a "$remotes/$host/.keys") == 600 ]] || fail "$host ~/.keys is not 0600"
        [[ ! -e "$remotes/$host/.keys.tmp" ]] || fail "$host left ~/.keys.tmp behind"
    done
    assert_file_contains "$remotes/host-a/.keys.bak" 'export OLD=1'
    [[ $(stat -c %a "$remotes/host-a/.keys.bak") == 600 ]] || fail "host-a backup is not 0600"
    [[ ! -e "$remotes/host-b/.keys.bak" ]] || fail "host-b got a backup without an existing file"
}

test_sync_pulls_and_applies_once
test_sync_resets_pi_settings_only
test_apps_default_skips_maintenance
test_update_syncs_before_apps
test_system_updates_ubuntu_packages
test_bootstrap_runs_full_installer
test_setup_runs_arch_setup_only_on_arch
test_fleet_updates_configured_hosts
test_fleet_add_and_remove_hosts
test_keys_push_replaces_remote_keys

echo "PASS: dotfiles CLI"
