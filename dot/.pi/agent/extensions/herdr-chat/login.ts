/**
 * The inbox's login: Pi's /login (account or API key), its prompts asked as ask_user questions, so
 * they show in the chat's ask card and in Pi's TUI alike.
 */

import type { Answer, AskOption, Question } from "./ask.ts";

type AuthType = "oauth" | "api_key";
type Prompt = { signal?: AbortSignal; type: "text" | "secret" | "manual_code" | "select"; message: string; options?: readonly { id: string; label: string; description?: string }[] };
type AuthEvent =
  | { type: "info"; message: string; links?: readonly { url: string; label?: string }[] }
  | { type: "auth_url"; url: string; instructions?: string }
  | { type: "device_code"; userCode: string; verificationUri: string }
  | { type: "progress"; message: string };

/** The part of Pi's ModelRuntime a login needs. */
export type LoginRuntime = {
  getProviders(): readonly { id: string; name?: string; auth?: { oauth?: unknown; apiKey?: { login?: unknown } } }[];
  getProviderAuthStatus(id: string): { configured: boolean; label?: string; source?: string };
  login(id: string, type: AuthType, interaction: { signal: AbortSignal; prompt(p: Prompt): Promise<string>; notify(e: AuthEvent): void }, options?: { getDeviceId?: () => string }): Promise<unknown>;
  refresh?(options: { providers: string[]; signal?: AbortSignal }): Promise<unknown>;
};

/** Asks questions as the asker does: resolves undefined when dismissed, by the user or by `signal`. */
export type AskFn = (questions: Question[], signal?: AbortSignal) => Promise<Answer>;

type Choice = { id: string; name: string; type: AuthType; label: string; description?: string };

/** What /login offers, as Pi's: each provider's account and API key logins. A query keeps the providers it names (exactly, if one is). */
export function loginChoices(runtime: LoginRuntime, query: string): Choice[] {
  const q = query.trim().toLowerCase();
  const choices: Choice[] = [];
  for (const provider of runtime.getProviders()) {
    const name = provider.name || provider.id;
    if (q && !provider.id.toLowerCase().includes(q) && !name.toLowerCase().includes(q)) continue;
    const status = runtime.getProviderAuthStatus(provider.id);
    const description = status.configured ? `set up (${status.label ?? status.source ?? "configured"})` : undefined;
    const add = (type: AuthType, kind: string) => {
      let label = `${name} · ${kind}`;
      if (choices.some((c) => c.label === label)) label += ` (${provider.id})`; // labels answer the question: they must differ
      choices.push({ id: provider.id, name, type, label, ...(description && { description }) });
    };
    if (provider.auth?.oauth) add("oauth", "account");
    if (provider.auth?.apiKey?.login) add("api_key", "API key");
  }
  const exact = choices.filter((c) => c.id.toLowerCase() === q);
  return (exact.length ? exact : choices).sort((a, b) => a.label.localeCompare(b.label));
}

/** A login event as markdown for the question's context. */
export function eventText(event: AuthEvent): string {
  switch (event.type) {
    case "auth_url":
      return [`[Open the sign-in page](${event.url})`, event.instructions].filter(Boolean).join("\n\n");
    case "device_code":
      return `Open [${event.verificationUri}](${event.verificationUri}) and enter the code \`${event.userCode}\`.`;
    case "info":
      return [event.message, ...(event.links ?? []).map((link) => `[${link.label || link.url}](${link.url})`)].join("\n\n");
    default:
      return event.message;
  }
}

const cancelled = () => new Error("Login cancelled");

/**
 * Runs one login. Resolves with the provider's name, or null when the user cancelled (Skip,
 * Escape, Cancel login); rejects when the login failed.
 */
export async function runLogin(runtime: LoginRuntime, ask: AskFn, query: string, getDeviceId?: () => string): Promise<string | null> {
  const choices = loginChoices(runtime, query);
  if (!choices.length) throw new Error(query.trim() ? `login: no provider matches "${query.trim()}"` : "login: no provider to log in to");
  const options: AskOption[] = choices.map(({ label, description }) => ({ label, ...(description && { description }) }));
  const picked = choices.length > 1 ? (await ask([{ question: "Log in to which provider?", options, multi: false }]))?.[0].selected[0] : choices[0].label;
  const choice = choices.find((c) => c.label === picked);
  if (!choice) return null;

  const flow = new AbortController();
  const notes: string[] = [];
  let progress = "";
  let queue: Promise<unknown> = Promise.resolve();
  let waiting: AbortController | undefined;
  const context = () => [...notes, progress].filter(Boolean).join("\n\n") || undefined;

  // One question at a time: a new one closes the waiting card and opens once the last one closed.
  const show = (question: Question, signal?: AbortSignal) => {
    waiting?.abort();
    waiting = undefined;
    const shown = queue.then(() => (signal?.aborted ? undefined : ask([question], signal)));
    queue = shown.catch(() => undefined);
    return shown;
  };

  // While the login waits on the browser or a device code: what to do, and a way out.
  const wait = () => {
    const stop = new AbortController();
    show({ question: `Log in to ${choice.name}`, context: context(), options: [{ label: "Cancel login" }], multi: false }, stop.signal).then(
      () => !stop.signal.aborted && flow.abort(),
      () => flow.abort(),
    );
    waiting = stop;
  };

  try {
    await runtime.login(
      choice.id,
      choice.type,
      {
        signal: flow.signal,
        async prompt(p) {
          const signal = p.signal ? AbortSignal.any([flow.signal, p.signal]) : flow.signal;
          const options = p.type === "select" ? (p.options ?? []).map((o) => ({ label: o.label, ...(o.description && { description: o.description }) })) : [];
          const reply = (await show({ question: p.message, context: context(), options, multi: false }, signal))?.[0];
          const value = p.type === "select" ? p.options?.find((o) => o.label === reply?.selected[0])?.id : reply?.text;
          if (!value) {
            if (!p.signal?.aborted) flow.abort(); // the user said no; not the login closing a prompt it no longer needs
            throw cancelled();
          }
          return value;
        },
        notify(event) {
          if (event.type === "progress") progress = event.message;
          else notes.push(eventText(event));
          wait();
        },
      },
      { getDeviceId },
    );
  } catch (err) {
    if (flow.signal.aborted || (err instanceof Error && err.message === cancelled().message)) return null;
    throw err;
  } finally {
    waiting?.abort();
    flow.abort(); // closes a prompt the login no longer waits for
    await queue;
  }
  // As Pi's /login: the provider's models, now that it has credentials.
  await runtime.refresh?.({ providers: [choice.id], signal: AbortSignal.timeout(15000) }).catch(() => undefined);
  return choice.name;
}
