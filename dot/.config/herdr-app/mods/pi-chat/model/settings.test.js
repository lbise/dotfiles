import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_SETTINGS, chatSettings } from "./settings.js";

test("defaults", () => {
  assert.deepEqual(DEFAULT_SETTINGS, { activity: "cells", width: 760 });
  assert.deepEqual(chatSettings(undefined), DEFAULT_SETTINGS);
  assert.deepEqual(chatSettings("nonsense"), DEFAULT_SETTINGS);
});

test("valid fields are kept, the others fall back", () => {
  assert.deepEqual(chatSettings({ activity: "text", width: 900 }), { activity: "text", width: 900 });
  // Accent and ground were chat settings once; stored ones are dropped.
  assert.deepEqual(chatSettings({ accent: "#64d6a5", ground: "graphite", activity: "", width: 700 }), DEFAULT_SETTINGS);
  assert.equal(chatSettings({ width: "900" }).width, 760);
});
