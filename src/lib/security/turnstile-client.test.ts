import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";

import { initTurnstile, SCRIPT_WAIT_MS } from "./turnstile-client.ts";

// The browser half of the Turnstile check, run against a small stand-in for
// the page: a window whose fetch records what was sent, and a document that
// keeps the script elements it is given. The test plays Turnstile's script
// by hand: it arrives, fails, or never comes.

const ORIGIN = "https://sign.example.test";
const SIGN_IN = `${ORIGIN}/api/auth/sign-in/email`;
const PROTECT = [{ method: "POST", path: "/api/auth/sign-in/email" }];

type FakeElement = {
  async?: boolean;
  dataset: Record<string, string>;
  onerror?: (() => void) | null;
  src?: string;
  style: Record<string, string>;
};

type Sent = { token: string | null; url: string };

/** Turnstile's API as the script would leave it: each run gives a token. */
function turnstileApi() {
  const widgets = new Map<string, { callback: (token: string) => void }>();
  let runs = 0;

  return {
    execute(id: string) {
      runs += 1;
      widgets.get(id)?.callback(`token-${String(runs)}`);
    },
    render(_container: unknown, options: Record<string, unknown>) {
      const id = `w${String(widgets.size + 1)}`;

      widgets.set(id, options as { callback: (token: string) => void });
      return id;
    },
    reset() {},
  };
}

function fakeBrowser(t: TestContext) {
  const scripts: FakeElement[] = [];
  const sent: Sent[] = [];
  const window: Record<string, unknown> = {
    fetch: async (input: string | URL | Request, init?: RequestInit) => {
      sent.push({
        token: new Headers(init?.headers).get("x-turnstile-token"),
        url: String(input),
      });

      return new Response("ok");
    },
    location: { href: `${ORIGIN}/sign-in`, origin: ORIGIN },
  };
  const document = {
    body: { appendChild() {} },
    createElement(tag: string): FakeElement {
      const element: FakeElement = { dataset: {}, style: {} };

      if (tag === "script") {
        scripts.push(element);
      }

      return element;
    },
    head: { appendChild() {} },
  };

  Object.assign(globalThis, { document, window });
  t.after(() => {
    Reflect.deleteProperty(globalThis, "document");
    Reflect.deleteProperty(globalThis, "window");
  });
  t.mock.timers.enable({ apis: ["setTimeout"] });

  initTurnstile({ protect: PROTECT, siteKey: "site-key" });

  /** What Turnstile's script does once it has run (null: without its API). */
  function arrive(script: FakeElement, api: unknown = turnstileApi()) {
    window.turnstile = api ?? undefined;
    const ready = new URL(script.src!).searchParams.get("onload")!;

    (window[ready] as () => void)();
  }

  const fetch = window.fetch as typeof globalThis.fetch;
  const signIn = () => fetch(SIGN_IN, { method: "POST" });

  return { arrive, fetch, scripts, sent, signIn, window };
}

/** Lets pending promises run (setImmediate is not mocked). */
const settle = () => new Promise((resolve) => setImmediate(resolve));

// A request that never settles fails the test rather than holding up the run.
const LIMIT = { timeout: 5_000 };

test(
  "a protected request carries a token once Turnstile's script arrives",
  LIMIT,
  async (t) => {
    const page = fakeBrowser(t);

    // Anything not protected goes straight through, without loading Turnstile.
    await page.fetch(`${ORIGIN}/api/envelopes`);
    assert.equal(page.scripts.length, 0);

    const request = page.signIn();
    await settle();
    assert.equal(page.scripts.length, 1);

    page.arrive(page.scripts[0]!);
    await request;

    assert.deepEqual(page.sent, [
      { token: null, url: `${ORIGIN}/api/envelopes` },
      { token: "token-1", url: SIGN_IN },
    ]);
  },
);

test(
  "a script that never arrives holds a protected request only until the load deadline",
  LIMIT,
  async (t) => {
    const page = fakeBrowser(t);
    const request = page.signIn();

    await settle();
    t.mock.timers.tick(SCRIPT_WAIT_MS - 1);
    await settle();
    assert.equal(page.sent.length, 0);

    t.mock.timers.tick(1);
    await request;

    // Sent without a token, for the server to refuse with its usual message.
    assert.deepEqual(page.sent, [{ token: null, url: SIGN_IN }]);
  },
);

test(
  "after a load fails, the next protected request tries the script again",
  LIMIT,
  async (t) => {
    const page = fakeBrowser(t);

    // The script's request fails outright.
    const first = page.signIn();
    await settle();
    page.scripts[0]!.onerror!();
    await first;

    // Then, once more, it loads without Turnstile's API.
    const second = page.signIn();
    await settle();
    assert.equal(page.scripts.length, 2);
    page.arrive(page.scripts[1]!, null);
    await second;

    // The third try works.
    const third = page.signIn();
    await settle();
    assert.equal(page.scripts.length, 3);
    page.arrive(page.scripts[2]!);
    await third;

    assert.deepEqual(
      page.sent.map((request) => request.token),
      [null, null, "token-1"],
    );
  },
);

test(
  "a script that arrives after its load gave up is used, not loaded again",
  LIMIT,
  async (t) => {
    const page = fakeBrowser(t);
    const first = page.signIn();

    await settle();
    t.mock.timers.tick(SCRIPT_WAIT_MS);
    await first;

    // The slow script turns up anyway. A failure it reports now changes
    // nothing either.
    page.arrive(page.scripts[0]!);
    page.scripts[0]!.onerror!();

    const second = page.signIn();
    await second;

    assert.equal(page.scripts.length, 1);
    assert.deepEqual(
      page.sent.map((request) => request.token),
      [null, "token-1"],
    );
  },
);
