import assert from "node:assert/strict";
import { test } from "node:test";
import { flatten, svgSize, textHash } from "./svg.js";

// The shape beautiful-mermaid writes.
const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120.5 60" width="120.5" height="60" style="--bg:#000000;--fg:#ffffff;background:var(--bg)">
<style>
  @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500&amp;display=swap');
  text { font-family: 'Inter', system-ui, sans-serif; }
  svg {
    --_text:          var(--fg);
    --_line:          var(--line, color-mix(in srgb, var(--fg) 50%, var(--bg)));
    --_arrow:         var(--accent, color-mix(in srgb, var(--fg) 85%, var(--bg)));
    --x-bar:          color-mix(in srgb, var(--bg) 75%, #ff0000 25%);
  }
  .bar { fill: var(--x-bar); }
</style>
<rect fill="var(--bg)" stroke="var(--_line)" /><text fill="var(--_text)">a</text><path stroke="var(--_arrow)" /><g fill="var(--nope)" />
</svg>`;

test("flatten: variables and color-mix become colours", () => {
  const out = flatten(SVG, { bg: "#000000", fg: "#ffffff", accent: "#123456" });
  assert.doesNotMatch(out, /var\(|color-mix|@import|--_/);
  assert.match(out, /<rect fill="#000000" stroke="#808080"/); // 50% of white on black
  assert.match(out, /<text fill="#ffffff"/);
  assert.match(out, /<path stroke="#123456"/); // a given variable wins over the fallback
  assert.match(out, /\.bar \{ fill: #400000; \}/); // 25% of red, written the other way round
  assert.match(out, /<g fill="none"/); // unknown, no fallback
  assert.match(out, /^<svg xmlns="[^"]*" viewBox="0 0 120.5 60" width="120.5" height="60">/); // root style gone
  assert.match(out, /text \{ font-family: 'Inter'/);
});

test("svgSize and textHash", () => {
  assert.deepEqual(svgSize(SVG), { w: 120.5, h: 60 });
  assert.equal(svgSize("<svg/>"), null);
  assert.equal(textHash("graph TD"), textHash("graph TD"));
  assert.notEqual(textHash("graph TD"), textHash("graph LR"));
  assert.match(textHash(""), /^[0-9a-z]+$/);
});
