#!/usr/bin/env python3
"""What a HIL setup holds right now, read on the setup itself.

The Machines mod runs it on each Herdr machine (python3 -c), dotfiles-fleet over ssh
(python3 - [--text|--unsaved] < probe.py). Read-only, except a quiet `git fetch` of
the dotfiles checkout so "behind" is current.

`andromeda` lists every ~/andromeda* folder with .git and sourceme (~/andromeda first), each with
its runs (process cwd inside it) and latest sanity run. `journal` is the end of
~/.local/state/andromeda-journal.jsonl (written by the zsh hook and the Pi extension). `sessions` are
the Pi sessions started in one of those folders lately, read from Pi's own session files, so they are
found on a machine without the extension too; `recording` says whether it has the extension (and the
zsh hook, from the same dotfiles), without which its build.py and sanity runs go unrecorded.

  (no option)  JSON for the mod
  --text       a few lines for people (dotfiles-fleet check)
  --unsaved    what would be left behind, one line each; exit 1 if anything (dotfiles-fleet release)
"""

import calendar
import json
import os
import pwd
import re
import socket
import subprocess
import sys
import time
from collections import deque
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HOME = Path.home()
ANDROMEDA = HOME / "andromeda"
JOURNAL = HOME / ".local/state/andromeda-journal.jsonl"
# shortcut: Pi's default folders; read PI_CODING_AGENT_DIR if they ever move.
PI_SESSIONS = HOME / ".pi/agent/sessions"
PI_JOURNAL = HOME / ".pi/agent/extensions/journal/index.ts"
SESSION_DAYS = 30
SANITY_URL = "https://ch03rdteam.phonak.com/shannon_sanity/{run}-{host}/index.html"


def git(repo, *args, timeout=30):
    try:
        r = subprocess.run(["git", "-C", str(repo), *args], capture_output=True, text=True, timeout=timeout)
    except (OSError, subprocess.TimeoutExpired):
        return None
    return r.stdout.strip() if r.returncode == 0 else None


def lines(text):
    return len(text.splitlines()) if text else 0


def repo(path, name, src=True, fetch=False):
    """A checkout's branch and the work in it that no remote has."""
    if fetch:
        git(path, "fetch", "-q", "--no-tags", timeout=15)
    branch = git(path, "symbolic-ref", "--short", "-q", "HEAD")
    counts = git(path, "rev-list", "--left-right", "--count", "HEAD...@{u}") if branch else None
    ahead, behind = (int(n) for n in counts.split()) if counts else (None, None)
    status = (git(path, "status", "--porcelain") or "").splitlines()
    untracked = sum(1 for line in status if line.startswith("??"))
    return {
        "name": name,
        "src": src,
        "branch": branch or git(path, "rev-parse", "--short", "HEAD") or "?",
        "upstream": counts is not None,
        "ahead": ahead,
        "behind": behind,
        # Tracked changes are what `c extract --force` destroys (checkout --force, reset --hard);
        # untracked files survive it but are still work only this machine has.
        "changed": len(status) - untracked,
        "untracked": untracked,
        "stashes": lines(git(path, "stash", "list")),
        # Commits on local branches that no remote branch has, extract_* snapshots included.
        "local": int(git(path, "rev-list", "--count", "--branches", "--not", "--remotes") or 0),
    }


def read(path):
    try:
        return Path(path).read_text(errors="replace")
    except OSError:
        return ""


def inside(cwd, root):
    return cwd is not None and (cwd == root or cwd.startswith(root + "/"))


def andromeda(root, host, runs):
    """One andromeda folder: env, checkouts, the runs started in it and its latest sanity run."""
    extracted = read(root / "component/extracted_components.txt")
    env = re.search(r"^SW_ENV\s*=\s*(\S+)", extracted, re.M)
    src = set(re.findall(r"^(\S+)\s*\[type=src\b", extracted, re.M))
    # Every checkout counts for unsaved work, binary components with an old clone too.
    names = sorted(p.parent.name for p in root.glob("*/.git"))
    with ThreadPoolExecutor(8) as pool:
        repos = list(pool.map(lambda n: repo(root / n, n, n in src), names))
    envs = sorted(p.name for p in (root / "infrastructure/env").glob("to*") if re.fullmatch(r"to\d+", p.name))
    real = os.path.realpath(root)
    runs = [r for r in runs if inside(r["cwd"], real)]
    return {
        "name": root.name,
        "path": str(root),
        "env": env.group(1) if env else None,
        "envs": envs,
        "repos": [repo(root, "top")] + repos,
        "runs": runs,
        "sanity": sanity(root, host, runs),
    }


def folders():
    """~/andromeda, then ~/andromeda-2 and the like."""
    return sorted(p for p in HOME.glob("andromeda*") if (p / ".git").exists() and (p / "sourceme").is_file())


def asics(host):
    """Boards on the harness, counted like andromeda's get_nb_shannon_p (without its version filter)."""
    cfgs = sorted((ANDROMEDA / "infrastructure/config").glob(host + ".*cfg"))
    if not cfgs:
        return None
    sections = re.split(r"^\[.*\]\s*$", read(cfgs[0]), flags=re.M)
    return sum(1 for s in sections if re.search(r"^\s*(uart_shannon_p_trace|shannon_p_uid)\s*=", s, re.M))


def running():
    """sanity.py and build.py runs on this machine, whoever started them."""
    found = []
    for proc in Path("/proc").iterdir():
        if not proc.name.isdigit() or int(proc.name) == os.getpid():
            continue
        try:
            argv = (proc / "cmdline").read_bytes().decode(errors="replace").split("\0")
            uid = proc.stat().st_uid
        except OSError:
            continue
        tool = next((Path(a).stem for a in argv if Path(a).name in ("sanity.py", "build.py")), None)
        if not tool:
            continue
        try:
            user = pwd.getpwuid(uid).pw_name
        except KeyError:
            user = str(uid)
        args = argv[next(i for i, a in enumerate(argv) if Path(a).stem == tool) + 1:]
        try:
            cwd = os.readlink(proc / "cwd")  # Other users' runs: not readable.
        except OSError:
            cwd = None
        found.append({"tool": tool, "args": " ".join(a for a in args if a), "user": user, "mine": uid == os.getuid(), "cwd": cwd})
    # A sanity run starts build.py for each step: its own builds are not news.
    sanity = {r["user"] for r in found if r["tool"] == "sanity"}
    return [r for r in found if r["tool"] == "sanity" or r["user"] not in sanity]


def sanity(root, host, runs):
    """The latest sanity run in andromeda folder `root`: its steps from progress.txt. `runs`: those in `root`."""
    root = root / "sanity"
    dirs = sorted(p for p in root.glob("[0-9]*_*") if p.is_dir()) if root.is_dir() else []
    if not dirs:
        return None
    run = dirs[-1]
    steps = {}
    for line in read(run / "progress.txt").splitlines():
        m = re.fullmatch(r"(.+) return code (-?\d+)", line.strip())
        if m:
            steps[m.group(1)] = int(m.group(2))
        elif line.strip().endswith(" will start"):
            steps[line.strip()[: -len(" will start")]] = None
    if (run / "index.html").exists():
        state = "done"
    elif any(r["tool"] == "sanity" and r["mine"] for r in runs):
        state = "running"
    else:
        state = "stopped"
    try:
        at = int(time.mktime(time.strptime(run.name[:15], "%Y%m%d_%H%M%S")))
    except ValueError:
        at = int(run.stat().st_mtime)
    current = [name for name, code in steps.items() if code is None]
    return {
        "name": run.name[16:],
        "at": at,
        "state": state,
        "step": current[-1] if current and state == "running" else None,
        "done": sum(1 for code in steps.values() if code is not None),
        "failed": [name for name, code in steps.items() if code not in (None, 0)],
        # Only finished runs are uploaded; old ones are cleaned from the server.
        "url": SANITY_URL.format(run=run.name, host=host) if state == "done" else None,
    }


def dotfiles():
    scripts = HOME / ".scripts"
    if not scripts.exists():
        return None
    return repo(Path(os.path.realpath(scripts)).parent, "dotfiles", fetch=True)


def journal():
    """The journal's last entries, oldest first; lines that aren't a JSON object are skipped."""
    # shortcut: last N lines, not a cursor; switch to a cursor if entries get lost between probes.
    try:
        with open(JOURNAL, errors="replace") as f:
            tail = deque(f, 200)
    except OSError:
        return []
    out = []
    for line in tail:
        try:
            entry = json.loads(line)
        except ValueError:
            continue
        if isinstance(entry, dict):
            # Pi writes a session's file only once it has a message: an unused one can't be reopened.
            if entry.get("kind") == "session" and entry.get("file"):
                entry["saved"] = os.path.exists(entry["file"])
            out.append(entry)
    return out


def sessions(roots):
    """Pi sessions started in andromeda folder `roots` in the last SESSION_DAYS, oldest first, as the journal has them:
    {t, kind, root, cwd, session, file, saved}. From each session file's first line (Pi writes the file once the
    session has a message, so each was used); Pi keeps a folder's sessions in one named after it."""
    prefix = "--" + str(ANDROMEDA)[1:].replace("/", "-")
    since = time.time() - SESSION_DAYS * 86400
    paths = [(str(r), os.path.realpath(r)) for r in roots]
    try:
        files = [f for d in PI_SESSIONS.iterdir() if d.name.startswith(prefix) for f in d.glob("*.jsonl")]
    except OSError:
        return []
    out = []
    for f in files:
        try:
            if f.stat().st_mtime < since:
                continue
            with open(f, errors="replace") as fh:
                head = json.loads(fh.readline())
            t = calendar.timegm(time.strptime(head["timestamp"][:19], "%Y-%m-%dT%H:%M:%S"))
        except (OSError, ValueError, KeyError, TypeError):
            continue
        cwd = head.get("cwd")
        root = next((r for r, real in paths if inside(cwd, r) or inside(cwd, real)), None)
        if head.get("type") == "session" and head.get("id") and root:
            out.append({"t": t, "kind": "session", "root": root, "cwd": cwd, "session": head["id"], "file": str(f), "saved": True})
    return sorted(out, key=lambda e: e["t"])


def probe():
    host = socket.gethostname().split(".")[0]
    runs = running()
    roots = folders()
    return {
        "host": host,
        "home": str(HOME),
        "asics": asics(host),
        "andromeda": [andromeda(root, host, runs) for root in roots],
        "dotfiles": dotfiles(),
        "runs": runs,
        "journal": journal(),
        "sessions": sessions(roots),
        "recording": PI_JOURNAL.exists(),
    }


def unsaved(report):
    """Work that only this machine has, one line per checkout ("andromeda-2/rom: ..." with several folders)."""
    out = []
    many = len(report["andromeda"]) > 1
    repos = [dict(r, name=f"{a['name']}/{r['name']}" if many else r["name"]) for a in report["andromeda"] for r in a["repos"]]
    for r in repos + ([report["dotfiles"]] if report["dotfiles"] else []):
        parts = []
        if r["changed"]:
            parts.append(f"{r['changed']} uncommitted")
        if r["untracked"]:
            parts.append(f"{r['untracked']} untracked")
        if r["stashes"]:
            parts.append(f"{r['stashes']} stashed")
        if r["local"]:
            parts.append(f"{r['local']} local-only commits")
        if parts:
            out.append(f"{r['name']}: {', '.join(parts)}")
    return out


def text(report):
    folders, d = report["andromeda"], report["dotfiles"]
    head = report["host"] + (f"  {report['asics']} ASIC" if report["asics"] else "")
    out = [head + ("" if folders else "  no ~/andromeda")]
    for a in folders:
        work = [f"{r['name']} {r['branch']}" for r in a["repos"] if r["src"]]
        out.append(f"  {a['name']:<10} env {a['env']}: " + ", ".join(work))
    if d:
        out.append("  dotfiles   " + (f"{d['behind']} behind" if d["behind"] else "up to date"))
    for r in report["runs"]:
        out.append(f"  running    {r['tool']} {r['args']}" + ("" if r["mine"] else f" ({r['user']})"))
    for a in folders:
        s = a["sanity"]
        if s and s["state"] != "running":
            failed = f", failed: {', '.join(s['failed'])}" if s["failed"] else ""
            where = f" in {a['name']}" if len(folders) > 1 else ""
            out.append(f"  sanity     {s['name']}{where} {s['state']} {time.strftime('%Y-%m-%d %H:%M', time.localtime(s['at']))}{failed}")
    out += ["  unsaved    " + line for line in unsaved(report)]
    return "\n".join(out)


def main():
    report = probe()
    if "--unsaved" in sys.argv:
        found = unsaved(report)
        print("\n".join(found))
        sys.exit(1 if found else 0)
    print(text(report) if "--text" in sys.argv else json.dumps(report))


main()
