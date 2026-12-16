#!/usr/bin/env bash
# Launch a command through Hyprland so its window opens on the workspace it was
# started from. Hyprland tags processes it spawns (HL_INITIAL_WORKSPACE_TOKEN,
# misc:initial_workspace_tracking); apps started by the elephant service don't
# get the tag and land on whatever workspace is focused when they map.
# Used as elephant's launch_prefix (dot/.config/elephant/desktopapplications.toml).

[[ $# -gt 0 ]] || { echo "Usage: $0 <cmd> [args..]" >&2; exit 1; }

cmd=$(printf '%q ' "$@")
exec hyprctl dispatch "hl.dsp.exec_cmd([==[$cmd]==])" >/dev/null
