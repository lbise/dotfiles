# Updating machines

The installer and updater have separate jobs. Use the complete installer on a
new machine (see `new-arch-machine.md` for Arch). Use the cheaper update
commands for routine work.

## Commands

The repository's `scripts` directory is linked to `~/.scripts`, which is on the
shell `PATH` through `dot/.exports`.

```bash
# Pull with --ff-only and apply configuration hooks once for the new commit.
dotfiles sync

# Check the default version-aware user applications for updates.
dotfiles apps

# Check only selected applications.
dotfiles apps herdr fzf

# Pull, apply configuration, then check user applications.
dotfiles update

# Upgrade system packages and install packages newly added to
# install/packages_<os>.sh. This is the only routine command that uses sudo.
dotfiles system

# Rerun the one-time Arch setup after adding a step to install/setup_arch.sh.
dotfiles setup

# Run the complete installer on a new machine.
dotfiles bootstrap
```

`dotfiles sync` refuses to pull when the repository has local changes. Commit,
stash, or remove those changes first. The one exception is Pi's settings
(`dot/.pi/agent/settings.<role>.json`, which `~/.pi/agent/settings.json` links
to): Pi rewrites them on its own, so when they are the only changes, sync keeps
a copy in `~/.local/state/dotfiles/` and resets them. It also uses `git pull --ff-only`, so it
will not create an unexpected merge commit.

The default `apps` set is delta, eza, fd, fzf, herdr, Neovim, ripgrep, tmux,
and win32yank (WSL only).
OpenCode and zsh are excluded because their installers can run remote install
scripts or change the login shell. Run either explicitly when wanted:

```bash
dotfiles apps opencode
dotfiles apps zsh
```

On Arch, package-owned applications such as fzf are skipped by `dotfiles apps`.
Use `dotfiles system` to update them through yay and pacman. On Ubuntu,
`dotfiles system` runs `apt-get update`, upgrades installed packages, and then
installs any packages newly declared by the repository.

## Apply hooks

After pulling a commit, `dotfiles sync` runs executable `*.sh` files under
`install/apply.d/` in filename order. The hooks apply symlinks and, on WSL,
copy the SSH config to the Windows profile for Windows apps such as the Herdr
GUI. Windows OpenSSH cannot include files from WSL. The first copy backs up a
hand-written Windows config to `config.bak.<timestamp>`.

The command records the successfully applied commit in:

```text
~/.local/state/dotfiles/applied-head
```

It writes the marker only after every hook succeeds. A failed hook therefore
runs again on the next sync. New setup work should be added as an idempotent
hook rather than added to the routine app updater.

## Updating SSH machines

The laptop keeps an untracked host list in `~/.config/dotfiles/hosts`, one SSH
destination per line, optionally followed by `# comment`. Manage it with:

```bash
dotfiles-fleet add user@workstation "Mauro"   # comment shown by list
dotfiles-fleet remove user@workstation
dotfiles-fleet list
```

`add` first tries a key login. If that fails, it runs `ssh-copy-id`, which
asks for the password once, and then checks the key login again. It only lists
the host once a key login works. It warns when the host does not have dotfiles
installed yet. `remove` only edits the list; it does not revoke the key on the
host.

On WSL, when the Windows Herdr app's `hc.exe` is on `PATH`, `add` also adds the
host to Herdr. Herdr uses Windows OpenSSH, which has its own ssh-agent and
`known_hosts`. `add` therefore checks a key login with `ssh.exe` first (and
records the host key), then runs `hc.exe machine add HOST --install`. It skips
hosts Herdr already has, matched by the remote hostname. Herdr sorts machines
by name, so `add` names the machine `N-LABEL`, with N one above the highest
existing number prefix. LABEL is the remote hostname without `ch03wx`, or the
`--label` option: `dotfiles-fleet add user@workstation "Mauro" --label ws`.
Running `add` again with a new comment replaces the old one. If the Windows
ssh-agent lacks the key, it warns and leaves Herdr alone. `remove` does not
remove the machine from Herdr; use `hc.exe machine rm NAME`.

Run the normal update on each host, sequentially:

```bash
dotfiles-fleet update
```

To see what each host holds (andromeda env and branches, runs in progress, the
latest sanity run, dotfiles state, and work only that host has):

```bash
dotfiles-fleet check
```

Before handing a setup back to a colleague:

```bash
dotfiles-fleet release user@workstation
```

It stops and lists any uncommitted or untracked files, stashes and local-only
commits in andromeda and dotfiles. `--force` releases anyway. Releasing unlists
the host and, on WSL, removes it from Herdr. Both commands run
`dot/.config/herdr-app/mods/machines/probe.py` on the host, the same probe the
Herdr Machines panel uses.

To install what a new machine lacks, add `--dotfiles` (clone this repository to
`~/gitrepo` and run `dotfiles bootstrap`, sudo included) and/or `--andromeda
GEN` (clone andromeda to `~/andromeda`, log in to Vault with `c login`, which may
prompt for your password, and extract GEN, e.g. `to5`):

```bash
dotfiles-fleet add user@workstation --dotfiles --andromeda to5
dotfiles-fleet setup user@workstation --dotfiles   # later, on a listed host
```

It runs over `ssh -A -t`: the clones use your forwarded agent, so the machine
needs no git key of its own, and sudo can prompt. What the machine already has
is left as it is, so a failed setup is retried by running `setup` again.

At work, the Herdr Machines panel drives the same commands: its Add form asks
whether to install dotfiles and which andromeda env, then opens a WSL terminal
running `dotfiles-fleet add` (or `setup` for a host Herdr already has). A listed
machine lacking either gets a Set up button. Release removes the machine from
Herdr and from the host list, leaving the machine untouched.

The panel's Update button (and `D` for every machine) runs the "Machines"
script from its Update scripts settings (sliders button in the header), by
default `dotfiles update` then `pi_update.sh` (installs the newest offline Pi
archive from the pool). The Tickets panel's Start work runs the same script
first on any machine but the local one ("Update first" toggle). The "Local
machine" script runs only from those settings ("Run locally"; in WSL when the
app runs on Windows); by default it builds that archive:
`pi update --all && pi_package.sh`.

Other supported fleet commands are `sync`, `apps`, and `system`. The `system`
command requests a TTY because sudo may prompt. Set `DOTFILES_HOSTS` to use a
different host-list file.

The remote machines must already have this repository installed and
`~/.scripts` linked. When a checkout is older than the `dotfiles` command, the
fleet runs `git pull --ff-only` there first. The following `sync` then applies
every hook. The symlink hook replaces whatever exists at a link path, real
files and folders included. On an old machine, check those paths first.

A failed host does not stop the others; the run ends with the list of failed
hosts.
