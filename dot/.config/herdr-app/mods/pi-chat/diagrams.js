// Mermaid diagrams in answers, drawn by beautiful-mermaid into SVG files under the
// app's folder (`image()` draws only those), one per diagram, colours, font and build
// of the renderer: data/pi-chat-diagrams/<hash>.svg. A file already there is read, not drawn again.
// Drawing runs on the UI thread (mods have no workers): about 250 ms for the first
// diagram that needs a layout, 5–50 ms after, so at most one is drawn per tick.

import { appHome, settings } from "herdr";
import * as fs from "fs/promises";
import { BUILD, renderMermaidSVG } from "./mermaid/beautiful-mermaid.js";
import { flatten, svgSize, textHash } from "./model/svg.js";

const DIR = "data/pi-chat-diagrams";

/** @type {Map<string, { code: string, bg: string, fg: string, font: string, status: "wanted"|"loading"|"ready"|"failed", rel: string, w: number, h: number }>} */
const diagrams = new Map();
let drawing = false;
let made = false; // the folder exists

/** Answers' mermaid blocks shown as their code (`Code` pressed), by block id. */
export const asCode = new Set();

/**
 * A diagram of `code` drawn in `bg`/`fg` ("#rrggbb"); asked for on the next `loadDiagrams`.
 * `status`: wanted, loading, ready (`rel` for `image()`, `w`/`h` its size), failed (not a diagram beautiful-mermaid draws).
 */
export function diagramFor(code, bg, fg) {
  const font = String(settings().ui_font || "Inter");
  const key = textHash(`${BUILD}|${bg}|${fg}|${font}|${code}`);
  let entry = diagrams.get(key);
  if (!entry) diagrams.set(key, (entry = { code, bg, fg, font, status: "wanted", rel: `${DIR}/${key}.svg`, w: 0, h: 0 }));
  return entry;
}

function filePath(rel) {
  const home = appHome();
  return home.includes("\\") ? `${home}\\${rel.replace(/\//g, "\\")}` : `${home}/${rel}`;
}

async function load(entry) {
  const path = filePath(entry.rel);
  const kept = await fs.readFile(path, "utf8").catch(() => null);
  let svg = kept && svgSize(kept) ? kept : null;
  if (!svg) {
    const { bg, fg, font } = entry;
    svg = flatten(renderMermaidSVG(entry.code, { bg, fg, font, transparent: true }), { bg, fg });
    if (!made) await fs.mkdir(filePath(DIR), { recursive: true });
    made = true;
    // shortcut: drawn files are never deleted (a few KB each), prune the folder if it ever grows large.
    await fs.writeFile(path, svg);
  }
  const size = svgSize(svg);
  if (!size) throw new Error("no size");
  entry.w = size.w;
  entry.h = size.h;
}

/** Starts the next diagram asked for since the last call; it redraws when it lands. */
export function loadDiagrams(cx) {
  if (drawing) return;
  const entry = [...diagrams.values()].find((e) => e.status === "wanted");
  if (!entry) return;
  entry.status = "loading";
  drawing = true;
  cx.spawn(async (cx) => {
    try {
      await load(entry);
      entry.status = "ready";
    } catch {
      entry.status = "failed";
    }
    drawing = false;
    cx.notify();
  });
}
