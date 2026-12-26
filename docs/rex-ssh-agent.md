# Rex SSH agent on leo-srv (Ubuntu)

Rex uses the OpenSSH agent at `$XDG_RUNTIME_DIR/ssh-agent.socket` as the
fallback behind each terminal's own socket. Headless user services get the
same local agent via `environment.d`. Ubuntu's GnuPG SSH listener stays
available, but its start/stop hooks no longer change `SSH_AUTH_SOCK`.

## Rollout

1. Check that `dot/.zshrc` excludes `leo-srv` from the `ssh-agent` plugin.
   Undo any local revert of that guard first. Don't set `SSH_AUTH_SOCK` in
   the shell. An empty forwarded agent is still a client agent.
2. Check that the runtime socket path is unused and review any existing
   overrides. Run the usual dotfiles symlink step (`install/symlinks.sh`).
   On this host only it links the user unit, both drop-ins and the SSH
   policy that disables automatic key addition and onward SSH agent
   forwarding by default. Use `ssh -A` or an explicit `ForwardAgent yes`
   in `~/.ssh/config.local` only for trusted destinations.
3. **Wait for an approved maintenance window.** Start a fresh systemd user
   manager (e.g. at the next planned reboot). Reloading units alone won't
   clear a previously imported GnuPG socket or change a running Rex server.
   Don't restart Rex under active panes.
4. Enable the local agent for headless use, even when Rex isn't running.
   Unlock once per agent lifetime from a trusted local session, explicitly
   targeting the local socket, never the inherited one:

   ```sh
   systemctl --user enable --now leo-ssh-agent.service
   SSH_AUTH_SOCK="$XDG_RUNTIME_DIR/ssh-agent.socket" ssh-add /path/to/key
   ```

Check `systemd-run --user --wait --pipe ssh-add -l` and `ssh-add -l` in two
new Rex terminals. The identities should match, not the socket names. From a
trusted client run `rex forward ssh-agent -s SESSION` against that server.
Existing and new panes should show only the client's identities. Stop the
forward with Ctrl-C: the same panes should see the local identity again.

For an isolated check with disposable keys and a private Rex server, run
`python3 scripts/tests/test-rex-ssh-agent.py` on Ubuntu with Rex installed.
It verifies the user units offline, not a running user manager.
