// One draft between the reply box and Pi's own input box. Coming to the chat
// takes Pi's draft into the reply box; leaving it (for the terminal or another
// tab) hands the reply box's text to Pi. While the chat shows, a draft something
// else gives Pi (the review mod's Submit, a move back in the tree) comes into the
// box too: in place of the box's text when it is untouched, else after it. What
// someone is typing is never replaced, and a draft Pi did not take stays here.

import { feedFor, sendCommand } from "./feeds.js";
import { takeDraft } from "./model/draft.js";
import { typedText } from "./model/transcript.js";

// Pi notices typing within a second: until then a fresher draft may still come in.
// The chat does not read while hidden, so the first read after arrival may also
// bring one (the draft the reply box handed Pi on leaving), however late it comes.
const SETTLE = 1500;

// After a tree move Pi's draft is the message as stored: a skill's whole body. The reply box
// takes it as typed, so sending runs the skill again and the conversation shows what was sent.
const piDraft = (state) => typedText((state && state.draft) || "");

export class SharedDraft {
  /** @param {import("./composer.js").Composer} composer */
  constructor(composer) {
    this.composer = composer;
    this.took = null; // { key, text, until, read }: Pi's draft as the reply box last took it
    this.kept = new Map(); // session key -> a draft Pi did not take (yet)
  }

  /** The chat shows this Pi now: the reply box takes its draft. */
  arrive(pi) {
    const state = feedFor(pi).chat.state;
    const text = this.kept.has(pi.key) ? this.kept.get(pi.key) : piDraft(state);
    this.composer.set(text);
    this.took = { key: pi.key, text, until: Date.now() + SETTLE, read: false };
  }

  /** After a read: Pi's draft changed since the box took it (model/draft.js says what the box does). */
  follow(pi) {
    const took = this.took;
    const state = feedFor(pi).chat.state;
    if (!took || took.key !== pi.key || !state || this.kept.has(pi.key)) return;
    const settling = !took.read || Date.now() <= took.until;
    took.read = true;
    const next = takeDraft(took.text, piDraft(state), this.composer.text(), settling);
    if (next.box !== null) this.composer.set(next.box);
    took.text = next.took;
  }

  /** Pi is about to set its draft (a move back to one of your messages): the reply box takes it, unless typed in meanwhile. */
  expect(pi, within) {
    this.kept.delete(pi.key);
    this.took = { key: pi.key, text: this.composer.text(), until: Date.now() + within, read: true };
  }

  /**
   * The chat stops showing this Pi: Pi's input box takes the reply box's text,
   * unless that is still what came from it.
   * @param {(cx: object) => void} failed Called when Pi did not take it.
   */
  leave(pi, cx, failed) {
    const text = this.composer.text();
    const took = this.took;
    this.took = null;
    if (took && took.key === pi.key && took.text === text && !this.kept.has(pi.key)) return;
    this.kept.set(pi.key, text);
    cx.spawn(async (cx) => {
      try {
        await sendCommand(feedFor(pi), { type: "draft", text });
        if (this.kept.get(pi.key) === text) this.kept.delete(pi.key);
      } catch {
        failed(cx);
      }
    });
  }
}
