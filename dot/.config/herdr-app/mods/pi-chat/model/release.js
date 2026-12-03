// Where Pi's own release stands, from state.json's `pi` (docs/herdr-chat.md).

/**
 * The next step for Pi's release: "updating" (pi update runs), "restart" (the new version is
 * installed, Pi still runs the old one), "update" (a newer one is out); null when Pi is up to date
 * or its extension does not say. With the version it is about (null when unknown).
 * @param {object|null} state Pi's state.json.
 * @returns {{ step: "updating"|"restart"|"update", version: string|null }|null}
 */
export function releaseStep(state) {
  const pi = state && state.pi;
  if (!pi || typeof pi !== "object") return null;
  const update = pi.update && typeof pi.update === "object" ? pi.update : null;
  const version = (value) => (typeof value === "string" && value ? value : null);
  if (update && update.status === "running") return { step: "updating", version: version(pi.latest) };
  if (update && update.status === "done") return { step: "restart", version: version(update.version) };
  return version(pi.latest) ? { step: "update", version: pi.latest } : null;
}
