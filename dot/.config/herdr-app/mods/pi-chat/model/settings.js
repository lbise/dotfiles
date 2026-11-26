// The chat's own settings: what they may be, and what they are when unset.
// Colours and fonts are the app's (Settings > Look), not the chat's.

/**
 * @typedef {object} ChatSettings
 * @property {"cells"|"text"} activity How a turn's tool activity is drawn.
 * @property {680|760|900} width Reading width in pixels.
 */

export const ACTIVITIES = ["cells", "text"];
export const WIDTHS = [680, 760, 900];

/** @type {ChatSettings} */
export const DEFAULT_SETTINGS = { activity: "cells", width: 760 };

/**
 * Valid settings from whatever was stored: each field that is missing or not
 * allowed takes its default.
 * @param {any} stored
 * @returns {ChatSettings}
 */
export function chatSettings(stored) {
  const given = stored && typeof stored === "object" ? stored : {};
  return {
    activity: ACTIVITIES.includes(given.activity) ? given.activity : DEFAULT_SETTINGS.activity,
    width: WIDTHS.includes(given.width) ? given.width : DEFAULT_SETTINGS.width,
  };
}
