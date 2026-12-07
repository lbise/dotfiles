// What the reply box does when Pi's own draft changed while the chat shows (draft.js).

/**
 * @param {string} took Pi's draft as the box last took it.
 * @param {string} draft Pi's draft now.
 * @param {string} box The box's text now.
 * @param {boolean} settling Just after arrival, or after a move back in the tree: a change then is
 *   Pi catching up with what the box handed it, or the message the person went back to.
 * @returns {{ box: string|null, took: string }} `box`: its new text, null to leave it.
 */
export function takeDraft(took, draft, box, settling) {
  if (draft === took) return { box: null, took };
  if (box === took) return { box: draft, took: draft }; // untouched: Pi's draft in its place
  // Typed in: the typing stays. Something new (a review sent to Pi) comes after it; while settling, nothing.
  if (settling || !draft.trim()) return { box: null, took: draft };
  return { box: box.trim() ? `${box.trimEnd()}\n\n${draft}` : draft, took: draft };
}
