#!/usr/bin/env bash
#
# One-time setup for an Arch Linux desktop or laptop.
#
# Installs the system stack the dotfiles assume (Hyprland session, SDDM, audio,
# network, Bluetooth) and configures what only needs doing once per machine:
# pacman options, services, fonts, the SDDM theme and laptop power management.
#
# Apps and tools belong in packages_arch.sh, which is meant to be rerun.
# This script is idempotent, so rerunning it after adding a step is safe.
# Services are enabled but not started; reboot when it finishes.

set -Eeuo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DOTFILES_ROOT="$(dirname "$SCRIPT_DIR")"
source "$SCRIPT_DIR/helpers.sh"

PACMAN_CONF=${PACMAN_CONF:-/etc/pacman.conf}
NM_WIFI_BACKEND_CONF=${NM_WIFI_BACKEND_CONF:-/etc/NetworkManager/conf.d/wifi-backend.conf}
IWD_MAIN_CONF=${IWD_MAIN_CONF:-/etc/iwd/main.conf}
IWD_WAIT_DROPIN=${IWD_WAIT_DROPIN:-/etc/systemd/system/iwd.service.d/wait-for-wlan0.conf}
ZRAM_CONF=${ZRAM_CONF:-/etc/systemd/zram-generator.conf}

# Swiss French. SDDM's greeter runs on X11 and falls back to US without this.
# Keep in step with kb_layout, kb_model and kb_variant in hypr/hyprland.lua.
X11_LAYOUT=ch
X11_MODEL=pc105
X11_VARIANT=fr

SYSTEM_PKGS=(
    # Session: Hyprland started by uwsm from SDDM
    hyprland uwsm
    # SDDM's greeter runs on X11 by default
    sddm xorg-server
    xdg-desktop-portal-hyprland xdg-desktop-portal-gtk
    qt5-wayland qt6-wayland
    polkit-kde-agent
    # Login keyring (unlocked by SDDM's PAM) that gcr-ssh-agent keeps SSH
    # key passphrases in, so herdr-core's BatchMode ssh works after a reboot
    gnome-keyring gcr-4
    # Audio
    pipewire pipewire-alsa pipewire-pulse wireplumber
    # Network: NetworkManager with its default Wi-Fi backend
    networkmanager wpa_supplicant
    # Regulatory database, otherwise Wi-Fi falls back to the restricted world domain
    wireless-regdb
    # Bluetooth
    bluez bluez-utils
    # system-bt-agent.py, the pairing agent behind the bar's Pair button
    python-gobject
    # Battery and desktop plumbing
    upower xdg-user-dirs xdg-utils
    # Fonts installers and base fonts
    curl unzip fontconfig noto-fonts noto-fonts-emoji ttf-liberation
    # system-login-install.sh
    python
    # Compressed swap in RAM, see configure_zram
    zram-generator
)

SYSTEM_SERVICES=(
    NetworkManager.service
    bluetooth.service
    sddm.service
    systemd-timesyncd.service
    fstrim.timer
)

LAPTOP_PKGS=(power-profiles-daemon)
LAPTOP_SERVICES=(power-profiles-daemon.service)

step() {
    echo ">> $*"
}

is_laptop() {
    compgen -G "/sys/class/power_supply/BAT*" >/dev/null
}

# Install stdin as a root-owned file, unless the file already has that content.
write_root_file() {
    local dst=$1 tmp
    tmp=$(mktemp)
    cat > "$tmp"
    if cmp -s "$tmp" "$dst"; then
        echo "$dst already configured"
    else
        sudo install -D -m 644 "$tmp" "$dst"
        echo "Wrote $dst"
    fi
    rm -f "$tmp"
}

# Enable Color, ParallelDownloads and the multilib repository (needed for Steam).
configure_pacman() {
    sed -e 's/^#Color$/Color/' \
        -e 's/^#ParallelDownloads/ParallelDownloads/' \
        -e '/^#\[multilib\]$/{s/^#//;n;s/^#Include/Include/}' \
        "$PACMAN_CONF" | write_root_file "$PACMAN_CONF"
}

install_system_packages() {
    local pkgs=("${SYSTEM_PKGS[@]}")
    if is_laptop; then
        pkgs+=("${LAPTOP_PKGS[@]}")
    fi
    # -Syu, not -Sy: syncing without upgrading leaves a partial upgrade.
    sudo pacman -Syu --noconfirm --needed "${pkgs[@]}"
}

configure_network() {
    # wpa_supplicant, not iwd: with iwd, a failed reconnect after a dropped
    # link came back as "no secrets" and NetworkManager stopped reconnecting.
    # Power save off: on the Latitude 5420 (ath10k) it lost the AP now and then.
    printf '[device]\nwifi.backend=wpa_supplicant\n\n[connection]\nwifi.powersave=2\n' |
        write_root_file "$NM_WIFI_BACKEND_CONF"

    # Older versions of this script set up iwd. Remove its config; iwd itself
    # is disabled in enable_services.
    local f
    for f in "$IWD_MAIN_CONF" "$IWD_WAIT_DROPIN"; do
        if [[ -e $f ]]; then
            sudo rm "$f"
            echo "Removed $f"
        fi
    done

    if systemctl is-enabled --quiet systemd-networkd.service 2>/dev/null; then
        echo "WARNING: systemd-networkd is enabled and will fight NetworkManager." >&2
        echo "After rebooting and checking that NetworkManager works, run:" >&2
        echo "  sudo systemctl disable --now systemd-networkd.service" >&2
    fi
}

# Without swap, an 8 GB laptop running Battle.net, a browser and an Electron
# app thrashed the page cache and hit the OOM killer. zram-generator creates
# the device at boot, so this takes effect after the reboot.
configure_zram() {
    printf '[zram0]\nzram-size = ram / 2\ncompression-algorithm = zstd\n' |
        write_root_file "$ZRAM_CONF"
}

# localectl writes /etc/X11/xorg.conf.d/00-keyboard.conf, which X11 reads.
configure_keyboard() {
    local status
    status=$(localectl status)
    if grep -qE "X11 Layout: $X11_LAYOUT\$" <<< "$status" &&
        grep -qE "X11 Model: $X11_MODEL\$" <<< "$status" &&
        grep -qE "X11 Variant: $X11_VARIANT\$" <<< "$status"; then
        echo "X11 keymap already configured"
    else
        sudo localectl set-x11-keymap "$X11_LAYOUT" "$X11_MODEL" "$X11_VARIANT"
        echo "Set X11 keymap to $X11_LAYOUT $X11_MODEL $X11_VARIANT"
    fi
}

enable_services() {
    local services=("${SYSTEM_SERVICES[@]}")
    if is_laptop; then
        services+=("${LAPTOP_SERVICES[@]}")
    fi
    # Enable only: starting NetworkManager now could drop the connection
    # mid-install, and starting SDDM would take over this TTY.
    sudo systemctl enable "${services[@]}"
    # iwd would fight wpa_supplicant for the Wi-Fi card.
    if systemctl is-enabled --quiet iwd.service 2>/dev/null; then
        sudo systemctl disable iwd.service
    fi
}

enable_user_services() {
    if command -v elephant >/dev/null 2>&1; then
        elephant service enable
    else
        echo "elephant not installed, skipping its user service"
    fi
    xdg-user-dirs-update
    # gcr's agent replaces OpenSSH's: it unlocks keys from the login keyring.
    # uwsm/env points the session's SSH_AUTH_SOCK at it.
    systemctl --user disable --now ssh-agent.socket ssh-agent.service 2>/dev/null || true
    systemctl --user enable --now gcr-ssh-agent.socket
}

install_fonts() {
    "$SCRIPT_DIR/fonts.sh"
}

# Copies the theme plus fonts from ~/.local/share/fonts, so fonts come first.
install_login_theme() {
    "$DOTFILES_ROOT/scripts/system/system-login-install.sh"
}

main() {
    is_arch || { echo "setup_arch.sh only supports Arch Linux" >&2; exit 1; }
    (( EUID != 0 )) || { echo "Run setup_arch.sh as your user, not root" >&2; exit 1; }

    step "Configuring pacman"
    configure_pacman
    step "Installing the system stack"
    install_system_packages
    step "Configuring NetworkManager"
    configure_network
    step "Configuring zram swap"
    configure_zram
    step "Configuring the X11 keymap for SDDM"
    configure_keyboard
    step "Enabling system services"
    enable_services
    step "Enabling user services"
    enable_user_services
    step "Installing fonts"
    install_fonts
    step "Installing the SDDM theme"
    install_login_theme

    echo "Arch setup done. Reboot to start SDDM and the new services."
}

if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
    main "$@"
fi
