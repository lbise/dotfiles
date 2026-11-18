// Files for the reply box: pasted, dropped or picked, each is first copied into
// data/pi-chat-uploads/ (so a picture can show as a thumbnail; `image()` draws only
// files under the app's folder), then on send uploaded to Pi's machine
// (`hc exec -i … base64 -di`) into a folder only its user reads. Copies older than
// a day go when the next ones are made.
// Windows does it in PowerShell; Linux in sh, with wl-paste (or xclip) for the
// clipboard and zenity for the file dialog.

import { appHome, exec } from "herdr";
import { IMAGE, shownName } from "./model/attach.js";

const DIR = "data/pi-chat-uploads";
const PICK_TIMEOUT = 600000; // the file dialog waits for the person
const TIMEOUT = 60000;

const quote = (text) => `'${String(text).replace(/'/g, "''")}'`; // PowerShell

// Where the files come from: each sets $paths, or saves the clipboard's picture itself.
const SOURCES = {
  paste: [
    "$img = [Windows.Forms.Clipboard]::GetImage()",
    "if ($img) { $n = \"$stamp-0-pasted.png\"; $img.Save((Join-Path $dir $n), [Drawing.Imaging.ImageFormat]::Png); $n } else { $paths = @([Windows.Forms.Clipboard]::GetFileDropList()) }",
  ],
  pick: [
    "$d = New-Object Windows.Forms.OpenFileDialog -Property @{ Multiselect = $true; Title = 'Attach to the message' }",
    "$owner = New-Object Windows.Forms.Form -Property @{ TopMost = $true }",
    "if ($d.ShowDialog($owner) -eq 'OK') { $paths = $d.FileNames }",
  ],
};

// Linux (bash): $1 the staging folder, $2 how, then the dropped paths. Prints the staged names.
const LINUX_STAGE = String.raw`set -e
dir=$1; how=$2; shift 2
mkdir -p "$dir"; find "$dir" -type f -mtime +1 -delete
stamp=$(date +%Y%m%d-%H%M%S-%3N)
# Folders are skipped: only files go to Pi.
copy() { i=0; while IFS= read -r p; do [ -f "$p" ] || continue; i=$((i+1)); n="$stamp-$i-$(basename "$p" | sed 's/[^A-Za-z0-9_.-]/_/g')"; cp "$p" "$dir/$n"; echo "$n"; done; }
case $how in
drop) printf '%s\n' "$@" | copy ;;
pick)
  command -v zenity >/dev/null || { echo "picking files needs zenity" >&2; exit 2; }
  { zenity --file-selection --multiple --title='Attach to the message' --separator=$'\n' || true; } | copy ;;
paste)
  if command -v wl-paste >/dev/null && [ -n "$WAYLAND_DISPLAY" ]; then
    types=$(wl-paste -l 2>/dev/null || true); get() { wl-paste -n -t "$1"; }
  elif command -v xclip >/dev/null; then
    types=$(xclip -selection clipboard -t TARGETS -o 2>/dev/null || true); get() { xclip -selection clipboard -t "$1" -o; }
  else echo "pasting needs wl-paste or xclip" >&2; exit 2; fi
  for t in png jpeg webp gif; do
    grep -qx "image/$t" <<<"$types" || continue
    ext=$t; [ "$t" = jpeg ] && ext=jpg
    n="$stamp-0-pasted.$ext"; get "image/$t" > "$dir/$n"; echo "$n"; exit 0
  done
  # Files copied in a file manager: file:// URIs, percent-encoded.
  if grep -qx text/uri-list <<<"$types"; then
    get text/uri-list | tr -d '\r' | sed -n 's|^file://[^/]*||p' | sed 's/\\/\\\\/g; s/%/\\x/g' | while IFS= read -r u; do printf '%b\n' "$u"; done | copy
  fi ;;
esac`;

// Linux: puts what comes base64 on stdin in a folder only its user reads, named $1; prints its path.
const RECEIVE = "umask 077; d=${TMPDIR:-/tmp}/herdr-chat-uploads-$(id -u); mkdir -p $d && base64 -di > $d/$1 && printf %s $d/$1";

/**
 * Copies files into the staging folder.
 * @param {"paste"|"pick"|"drop"} how
 * @param {string[]} [paths] For "drop": absolute paths on this computer.
 * @returns {Promise<{ rel: string, name: string, image: boolean }[]>} Nothing when the clipboard held no file or the dialog was cancelled.
 */
export async function stageFiles(how, paths = []) {
  const home = appHome();
  if (!home.includes("\\")) return staged(await exec("bash", ["-c", LINUX_STAGE, "pi-chat", `${home}/${DIR}`, how, ...paths], { timeout: how === "pick" ? PICK_TIMEOUT : TIMEOUT }));
  const source = how === "drop" ? [`$paths = @(${paths.map(quote).join(", ")})`] : SOURCES[how];
  const script = [
    "$ErrorActionPreference = 'Stop'",
    "Add-Type -AssemblyName System.Windows.Forms, System.Drawing",
    `$dir = ${quote(`${home}\\${DIR.replace(/\//g, "\\")}`)}`,
    "New-Item -ItemType Directory -Force $dir | Out-Null",
    "Get-ChildItem $dir -File | Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-1) } | Remove-Item -Force",
    "$stamp = (Get-Date).ToString('yyyyMMdd-HHmmss-fff')",
    "$paths = @()",
    ...source,
    "$i = 0",
    // Folders are skipped: only files go to Pi.
    "foreach ($p in $paths) { if (Test-Path -LiteralPath $p -PathType Leaf) { $i++; $n = \"$stamp-$i-\" + ([IO.Path]::GetFileName($p) -replace '[^\\w.-]', '_'); Copy-Item -LiteralPath $p -Destination (Join-Path $dir $n); $n } }",
  ].join("; ");
  return staged(await exec("powershell", ["-NoProfile", "-NonInteractive", "-STA", "-Command", script], { timeout: how === "pick" ? PICK_TIMEOUT : TIMEOUT }));
}

/** The staged names a staging script printed, as files for the reply box. */
function staged(result) {
  if (result.code !== 0) throw new Error(result.stderr.trim() || `exit ${result.code}`);
  return result.stdout
    .split(/\r?\n/)
    .filter(Boolean)
    .map((name) => ({ rel: `${DIR}/${name}`, name: shownName(name), image: IMAGE.test(name) }));
}

/**
 * Uploads a staged file to Pi's machine. Resolves with its absolute path there.
 * @param {string|null} machine Null: this computer (Linux only).
 * @param {string} rel A staged file's `rel`.
 */
export async function uploadFile(machine, rel) {
  const home = appHome();
  const name = rel.replace(/.*\//, ""); // staged names are [\w.-] only: no quoting needed on the far side
  if (!home.includes("\\")) {
    const script = 'set -e; if [ -n "$1" ]; then base64 -w0 "$2" | hc exec -i --on "$1" sh -c "$4" sh "$3"; else base64 -w0 "$2" | sh -c "$4" sh "$3"; fi';
    return uploaded(await exec("sh", ["-c", script, "pi-chat", machine || "", `${home}/${rel}`, name, RECEIVE], { timeout: TIMEOUT }));
  }
  if (!machine) throw new Error("no machine");
  const script = [
    "$ErrorActionPreference = 'Stop'",
    `$b = [Convert]::ToBase64String([IO.File]::ReadAllBytes(${quote(`${home}\\${rel.replace(/\//g, "\\")}`)}))`,
    // -i: PowerShell ends what it pipes with CRLF, which plain base64 -d refuses.
    `$b | & hc exec -i --on ${quote(machine)} sh -c ${quote(RECEIVE)} sh ${quote(name)}`,
    "if ($LASTEXITCODE -ne 0) { exit 3 }",
  ].join("; ");
  return uploaded(await exec("powershell", ["-NoProfile", "-NonInteractive", "-Command", script], { timeout: TIMEOUT }));
}

function uploaded(result) {
  const path = result.stdout.trim();
  if (result.code !== 0 || !path.startsWith("/")) throw new Error(result.stderr.trim() || `exit ${result.code}`);
  return path;
}
