import assert from "node:assert/strict";
import { test } from "node:test";
import { releaseStep } from "./release.js";

test("the release step: update, updating, then restart", () => {
  assert.equal(releaseStep(null), null);
  assert.equal(releaseStep({}), null); // an older extension
  assert.equal(releaseStep({ pi: { version: "1.7.0", latest: null, update: null } }), null);
  assert.deepEqual(releaseStep({ pi: { version: "1.7.0", latest: "1.8.0", update: null } }), { step: "update", version: "1.8.0" });
  assert.deepEqual(releaseStep({ pi: { version: "1.7.0", latest: "1.8.0", update: { status: "running" } } }), { step: "updating", version: "1.8.0" });
  assert.deepEqual(releaseStep({ pi: { version: "1.7.0", latest: "1.8.0", update: { status: "done", version: "1.8.0" } } }), { step: "restart", version: "1.8.0" });
  assert.deepEqual(releaseStep({ pi: { version: "1.7.0", latest: null, update: { status: "done", version: null } } }), { step: "restart", version: null });
});
