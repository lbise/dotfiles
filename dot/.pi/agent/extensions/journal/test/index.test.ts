import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { andromedaRoot, isAndromedaRun, tail } from "../index.ts";

const zshWork = new URL("../../../../../.zsh_work", import.meta.url).pathname;

const runs = [
  "python3 build.py --platform=pevb",
  "python3 /home/x/andromeda/build.py --platform=pevb -p foo",
  "./build.py -h",
  "cd ~/andromeda && source sourceme && python3 -u build.py --platform=x",
  "/home/x/andromeda/tools/devcontainer-exec.py --env to4 python3 /home/x/andromeda/sanity.py to4 smoke",
  "python3.10 sanity.py to4 smoke 2>&1 | tail -50",
  "echo start\npython3 build.py",
];
const notRuns = ["vim build.py", "cat sanity.py", "git add build.py", "python3 -m pytest build_test.py", "ls rebuild.py", "grep -n x build.pyc"];

test("isAndromedaRun matches commands that run build.py or sanity.py", () => {
  for (const command of runs) assert.ok(isAndromedaRun(command), command);
  for (const command of notRuns) assert.ok(!isAndromedaRun(command), command);
});

test("isAndromedaRun skips a heredoc's text", () => {
  assert.ok(!isAndromedaRun("cat > README.md <<'EOF'\nbuild.py -p rom/prj/docs/pwp\nEOF"));
  assert.ok(isAndromedaRun("cat > a <<EOF\nx\nEOF\npython3 build.py"));
});

test("is_andromeda_run in .zsh_work follows the same rule", () => {
  const script = `autoload -Uz add-zsh-hook; source ${zshWork}; for c in "$@"; do is_andromeda_run "$c" && print 1 || print 0; done`;
  const all = [...runs, ...notRuns];
  const out = execFileSync("zsh", ["-fc", script, "zsh", ...all], { encoding: "utf8" }).trim().split("\n");
  assert.deepEqual(out, all.map((command) => (runs.includes(command) ? "1" : "0")));
});

test("andromedaRoot finds the nearest ~/andromeda* folder with a sourceme", () => {
  const home = mkdtempSync(join(tmpdir(), "journal-"));
  mkdirSync(join(home, "andromeda-2", "rom", "src"), { recursive: true });
  writeFileSync(join(home, "andromeda-2", "sourceme"), "");
  assert.equal(andromedaRoot(join(home, "andromeda-2", "rom", "src"), home), join(home, "andromeda-2"));
  assert.equal(andromedaRoot(join(home, "other"), home), undefined);
});

test("tail keeps the last 20 lines", () => {
  const output = Array.from({ length: 30 }, (_, i) => `line ${i}`).join("\n") + "\n";
  assert.equal(tail(output).split("\n").length, 20);
  assert.ok(tail(output).endsWith("line 29"));
});
