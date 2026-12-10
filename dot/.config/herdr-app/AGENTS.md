# Herdr desktop app configuration

This directory is the dotfiles source for the **Herdr desktop app** configuration. The app runs natively on Windows (work machine, with WSL) and on Arch Linux (home desktop). `scripts/herdr-app-link` links the tracked files here into the app's config: `%USERPROFILE%\.config\herdr-app` when run from WSL, `~/.config/herdr-app` on native Linux (where `install/symlinks.sh` runs it).

Mods must work on both. On Windows "this computer" (`machine`/`on` null) is Windows and Pi runs only on other machines (WSL is one); on Linux this computer runs Pi too. `appHome()` containing a backslash is how mods tell the two apart. On Windows, which Herdr WSL machine is "local" (the laptop for Tickets, where dotfiles-fleet runs) is a setting: Machines panel › Settings › Local machine (shared `machines.local`; unset: the first WSL machine in Herdr). Never pick it by distro name in code.

## Windows setup

- There is intentionally no Windows shell workflow. WSL is configured as a Herdr machine, alongside the remote Linux machines. Do not mistake this for the app running inside WSL.
- The Windows GUI is `herdr-app`. It talks to `herdr-core` (`hc`), which runs terminals and agents on whichever machine is selected. Commands launched for a machine run on that machine (for WSL, in Linux/WSL).
- The older `herdr` terminal app/server in WSL is separate. Its `~/.config/herdr/config.toml` does not configure this GUI.
- The app's live/generated guide is `%USERPROFILE%\.config\herdr-app\AGENTS.md`. This tracked file documents the dotfiles source and setup; the live guide documents the app APIs and customization details.

## Where to make changes

- Edit tracked files under this directory, not the Windows profile copy. `scripts/herdr-app-link` links top-level JSON files, `themes/*.json`, `layouts/*.json`, and `mods/*/` into the Windows app config.
- Settings and keybindings are JSON. UI structure/custom behavior is implemented through layouts and mods; themes are JSON. Mods use the app's JavaScript/TypeScript API and are not Windows shell scripts.
- After editing a linked file or mod from WSL, run `scripts/herdr-app-link`: the app gets no change notifications from the WSL side, and only reloads a file or mod whose link is replaced. Without it the change shows only after an app restart.
- On native Linux the links point straight at the repo. Re-running `scripts/herdr-app-link` there also replaces each link, which makes the app reload it.
- If a linked file or mod must be added, check `scripts/herdr-app-link`'s glob patterns and run the script (from WSL for the Windows app) to link it. Windows symlinks require Developer Mode or an elevated WSL session.
- A mod's external commands should use the Herdr app API (`exec`) and specify the target machine when needed. Keep machine-specific command assumptions explicit; prefer portable shell commands if the command may run on different Linux machines.

## Machine updates

`mods/machines/updates.js` owns the global Updates footer, background probes and the dedicated Updates window. All three Leo layouts mount the Machines mod with `props.footer`; it must stay mounted for update monitoring, even while the Machines panel is hidden. It merges tracked machines with WSL (Windows) or this computer (Linux). Machine update actions enqueue jobs here, rather than opening terminals in workspaces. Each job runs in its own `hc` terminal, records its exit code under `~/.local/state/herdr-updates/`, then retains a shell so Herdr does not close its terminal window. Results and requests live in shared `machines.update-*` keys. On completion the monitor immediately runs `probe.py` again. Update commands still come from shared `machines.update` (the Machines panel's Update scripts).

## Themes and fonts

- Pick the theme in Settings > Look; `themes/*.json` are the shipped ones (see DESIGN.md › Themes). Mods take every colour from `theme()` and must not hard-code hex values or set colour overrides in `settings.json`.
- `leo-tabs` writes the picked theme's name into `settings.json`; Neovim's `core/theme.lua` maps it to a colour scheme. A new theme needs an entry there too (its terminal `background` must equal the scheme's Normal background).
- Fonts: the interface font (`ui_font`) for words and the terminal font (`font`) for figures and code, read live through each mod's `mono()`. Never name a font in a mod. `scripts/herdr-app-fonts` downloads the suggested fonts into `mods/leo-fonts/fonts/` (git-ignored; run once per machine, then restart Herdr).
