// beautiful-mermaid's SVG colours itself with CSS variables and color-mix(), which
// the app's SVG renderer does not know: `flatten` resolves them to plain colours.

/** "#rgb" or "#rrggbb(aa)" as "#rrggbb", else null. */
function hex6(color) {
  const c = color.trim();
  if (/^#[0-9a-f]{3}$/i.test(c)) return "#" + [...c.slice(1)].map((x) => x + x).join("");
  return /^#[0-9a-f]{6}/i.test(c) ? c.slice(0, 7).toLowerCase() : null;
}

/** color-mix(in srgb, a pa%, b pb%) of two hex colours; a share left out is the rest of 100. */
function mix(a, pa, b, pb) {
  const A = hex6(a);
  const B = hex6(b);
  if (!A || !B) return a;
  const wa = pa != null ? pa : pb != null ? 100 - pb : 50;
  const channel = (h, at) => parseInt(h.slice(at, at + 2), 16);
  return "#" + [1, 3, 5].map((at) => Math.round((channel(A, at) * wa + channel(B, at) * (100 - wa)) / 100).toString(16).padStart(2, "0")).join("");
}

const VAR = /var\(--([\w-]+)(?:\s*,\s*((?:[^()]|\([^()]*\))*))?\)/g;
const MIX = /color-mix\(in srgb,\s*([^,%)]+?)(?:\s+([\d.]+)%)?\s*,\s*([^,%)]+?)(?:\s+([\d.]+)%)?\s*\)/g;

/**
 * The SVG with every `var(--x)` and `color-mix()` replaced by a colour, the variables'
 * declarations, the web-font @imports and the root's style attribute gone.
 * @param {string} svg
 * @param {Record<string, string>} given Variables set from outside, e.g. { bg: "#1e1e2e", fg: "#cdd6f4" }.
 */
export function flatten(svg, given) {
  const vars = Object.assign({}, given);
  for (const [, name, value] of svg.matchAll(/--([\w-]+)\s*:\s*([^;}"]+)/g)) if (!(name in given)) vars[name] = value.trim();
  const resolve = (text, depth) => {
    let out = text;
    // Innermost first; a variable that names an unknown one with no fallback is none.
    for (let pass = 0; pass < 20 && out.includes("var(--"); pass++) {
      out = out.replace(VAR, (_m, name, fallback) => (name in vars && depth < 8 ? resolve(vars[name], depth + 1) : fallback != null ? fallback.trim() : "none"));
    }
    return out.replace(MIX, (_m, a, pa, b, pb) => mix(a, pa != null ? Number(pa) : null, b, pb != null ? Number(pb) : null));
  };
  const bare = svg
    .replace(/@import url\([^)]*\);?/g, "")
    .replace(/\s*--[\w-]+\s*:\s*[^;}"]+;?/g, "")
    .replace(/(<svg\b[^>]*?)\s*style="[^"]*"/, "$1");
  return resolve(bare, 0);
}

/** The width and height of an SVG's viewBox, or null. */
export function svgSize(svg) {
  const m = /viewBox="[-\d.]+ [-\d.]+ ([\d.]+) ([\d.]+)"/.exec(svg);
  return m ? { w: Number(m[1]), h: Number(m[2]) } : null;
}

/** A short stable name for a text (cyrb53), for cache files. */
export function textHash(text) {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}
