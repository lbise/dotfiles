## Herdr app

At work, the Herdr GUI runs natively on Windows (using WSL as one of its machines). At home, it runs natively on Arch Linux or Ubuntu, with no Windows or WSL involved. Its config lives in `dot/.config/herdr-app/`; see `dot/.config/herdr-app/AGENTS.md` before looking for Herdr config in WSL.

To drive or screenshot the dev Herdr window, use only `scripts/herdr-app-dev`. At work, never write or run ad-hoc PowerShell (or other Windows scripts) in `%TEMP%` or elsewhere: corporate endpoint security flags scripts that post keys/mouse to windows as keyloggers. If `herdr-app-dev` cannot do what you need (e.g. key chords with Shift/Ctrl), say so and stop; do not work around it.
