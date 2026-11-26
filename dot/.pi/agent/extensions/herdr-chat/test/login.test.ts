import assert from "node:assert/strict";
import test from "node:test";

import type { Question } from "../ask.ts";
import { eventText, type LoginRuntime, loginChoices, runLogin } from "../login.ts";

const providers = [
  { id: "anthropic", name: "Anthropic", auth: { oauth: {}, apiKey: { login: () => {} } } },
  { id: "openai", name: "OpenAI", auth: { apiKey: {} } }, // ambient key only: nothing to log in to
  { id: "github-copilot", name: "GitHub Copilot", auth: { oauth: {} } },
];

function runtime(login: LoginRuntime["login"]): LoginRuntime & { refreshed: string[][] } {
  const refreshed: string[][] = [];
  return {
    refreshed,
    getProviders: () => providers,
    getProviderAuthStatus: (id) => (id === "anthropic" ? { configured: true, label: "stored" } : { configured: false }),
    login,
    refresh: async ({ providers }) => void refreshed.push(providers),
  };
}

/** An ask that records what it was asked and answers with `reply(question)`; undefined dismisses. */
function asker(reply: (q: Question, signal?: AbortSignal) => Promise<{ selected: string[]; text: string } | undefined> | { selected: string[]; text: string } | undefined) {
  const asked: Question[] = [];
  return {
    asked,
    ask: async (questions: Question[], signal?: AbortSignal) => {
      asked.push(questions[0]);
      const r = await reply(questions[0], signal);
      return r && [r];
    },
  };
}

test("login offers each provider's account and API key logins; a query narrows them", () => {
  const r = runtime(async () => ({}));
  assert.deepEqual(loginChoices(r, "").map((c) => [c.label, c.type, c.description]), [
    ["Anthropic · account", "oauth", "set up (stored)"],
    ["Anthropic · API key", "api_key", "set up (stored)"],
    ["GitHub Copilot · account", "oauth", undefined],
  ]);
  assert.deepEqual(loginChoices(r, "copilot").map((c) => c.id), ["github-copilot"]);
  assert.deepEqual(loginChoices(r, "OpenAI"), []);
});

test("events read as markdown", () => {
  assert.equal(eventText({ type: "auth_url", url: "https://x/a", instructions: "Paste the code" }), "[Open the sign-in page](https://x/a)\n\nPaste the code");
  assert.equal(eventText({ type: "device_code", userCode: "AB-12", verificationUri: "https://x/d" }), "Open [https://x/d](https://x/d) and enter the code `AB-12`.");
});

test("an account login: provider picked, sign-in page shown, the pasted code returned", async () => {
  let got: unknown;
  const r = runtime(async (id, type, interaction) => {
    interaction.notify({ type: "auth_url", url: "https://x/a" });
    got = [id, type, await interaction.prompt({ type: "manual_code", message: "Paste the redirect URL" })];
    return {};
  });
  const { ask, asked } = asker((q, signal) => {
    if (q.question === "Log in to which provider?") return { selected: ["GitHub Copilot · account"], text: "" };
    if (q.options[0]?.label === "Cancel login") return new Promise((resolve) => signal!.addEventListener("abort", () => resolve(undefined)));
    return { selected: [], text: "https://localhost/cb?code=1" };
  });
  assert.equal(await runLogin(r, ask, ""), "GitHub Copilot");
  assert.deepEqual(got, ["github-copilot", "oauth", "https://localhost/cb?code=1"]);
  assert.deepEqual(r.refreshed, [["github-copilot"]]);
  const prompt = asked.find((q) => q.question === "Paste the redirect URL")!;
  assert.equal(prompt.context, "[Open the sign-in page](https://x/a)");
});

test("a select prompt answers with the option's id; one provider asks no provider question", async () => {
  const r = runtime(async (_id, _type, interaction) => interaction.prompt({ type: "select", message: "Which plan?", options: [{ id: "pro", label: "Pro" }] }));
  const { ask, asked } = asker(() => ({ selected: ["Pro"], text: "" }));
  assert.equal(await runLogin(r, ask, "copilot"), "GitHub Copilot");
  assert.deepEqual(asked.map((q) => q.question), ["Which plan?"]);
});

test("dismissing a prompt, or the waiting card, cancels the login without an error", async () => {
  const prompted = runtime(async (_id, _type, interaction) => interaction.prompt({ type: "secret", message: "API key" }));
  assert.equal(await runLogin(prompted, asker(() => undefined).ask, "copilot"), null);

  // Waiting on a device code: Cancel login aborts the flow.
  const waiting = runtime((_id, _type, interaction) => {
    interaction.notify({ type: "device_code", userCode: "AB-12", verificationUri: "https://x/d" });
    return new Promise((_resolve, reject) => interaction.signal.addEventListener("abort", () => reject(new Error("aborted"))));
  });
  assert.equal(await runLogin(waiting, asker(() => ({ selected: ["Cancel login"], text: "" })).ask, "copilot"), null);
  assert.deepEqual(waiting.refreshed, []);
});

test("a failed login rejects", async () => {
  const r = runtime(async () => {
    throw new Error("token exchange failed");
  });
  await assert.rejects(runLogin(r, asker(() => undefined).ask, "copilot"), /token exchange failed/);
  await assert.rejects(runLogin(r, asker(() => undefined).ask, "nope"), /no provider matches "nope"/);
});
