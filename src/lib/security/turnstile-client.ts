import { type BotProtectedRoute } from "./botid-routes.ts";

// The browser half of the Turnstile check (the server half is turnstile.ts).
//
// Like Vercel BotID's client, it changes no form: it wraps fetch, and for
// each request on the protected list it gets a fresh Turnstile token and
// sends it in a header. Tokens are single use and last five minutes, so one
// is made per request, just before it is sent.
//
// The widget is invisible unless Turnstile wants the visitor to do
// something (appearance "interaction-only"); then it shows in a small box
// at the foot of the page. If no token can be had (the script is blocked or
// too slow to arrive, or the challenge is not passed), the request goes
// without one and the server refuses it with a message the forms already
// show. A script that failed to load is tried again on the next request.

export const DEFAULT_TURNSTILE_SCRIPT_URL =
  "https://challenges.cloudflare.com/turnstile/v0/api.js";

const TOKEN_HEADER = "x-turnstile-token";
/**
 * Long enough for the script to arrive on a slow connection. It has its own
 * limit, apart from the challenge's, because a request that stalls while
 * loading would otherwise wait forever, and every request after it too.
 */
export const SCRIPT_WAIT_MS = 15_000;
/** Long enough for a person to answer a challenge if one is shown. */
const TOKEN_WAIT_MS = 120_000;
const READY_CALLBACK = "__signudocTurnstileReady";

type TurnstileApi = {
  execute(widgetId: string): void;
  render(container: HTMLElement, options: Record<string, unknown>): string;
  reset(widgetId: string): void;
};

declare global {
  interface Window {
    [READY_CALLBACK]?: () => void;
    turnstile?: TurnstileApi;
  }
}

function matches(
  routes: readonly BotProtectedRoute[],
  method: string,
  pathname: string,
): boolean {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;

  return routes.some(
    (route) =>
      route.path === path &&
      route.method.toUpperCase() === method.toUpperCase(),
  );
}

export function initTurnstile({
  protect,
  scriptUrl = DEFAULT_TURNSTILE_SCRIPT_URL,
  siteKey,
}: {
  protect: readonly BotProtectedRoute[];
  scriptUrl?: string;
  siteKey: string;
}): void {
  if (typeof window === "undefined") {
    return;
  }

  const originalFetch = window.fetch.bind(window);
  let api: Promise<TurnstileApi> | null = null;
  let widgetId: string | null = null;
  let used = false;
  let deliver: ((token: string | null) => void) | null = null;
  // One token at a time: the widget can only run one challenge.
  let queue: Promise<unknown> = Promise.resolve();

  function loadApi(): Promise<TurnstileApi> {
    // A script that arrived after an earlier load gave up on it is used as
    // it is, rather than loading a second copy.
    if (!api && window.turnstile) {
      api = Promise.resolve(window.turnstile);
    }

    api ??= new Promise<TurnstileApi>((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(
        () => fail("Turnstile took too long to load."),
        SCRIPT_WAIT_MS,
      );

      function settle(): boolean {
        if (settled) {
          return false;
        }

        settled = true;
        clearTimeout(timer);
        return true;
      }

      function fail(message: string) {
        if (settle()) {
          // Not remembered, so a later request can try again. While this
          // load was pending no other could start, so `api` is still it.
          api = null;
          reject(new Error(message));
        }
      }

      window[READY_CALLBACK] = () => {
        if (!window.turnstile) {
          fail("Turnstile loaded without its API.");
        } else if (settle()) {
          resolve(window.turnstile);
        }
      };

      const script = document.createElement("script");
      const url = new URL(scriptUrl, window.location.href);

      url.searchParams.set("render", "explicit");
      url.searchParams.set("onload", READY_CALLBACK);
      script.src = url.toString();
      script.async = true;
      script.onerror = () => fail("Turnstile could not be loaded.");
      document.head.appendChild(script);
    });

    return api;
  }

  function container(): HTMLElement {
    const box = document.createElement("div");

    box.dataset.signudocTurnstile = "";
    Object.assign(box.style, {
      bottom: "16px",
      left: "50%",
      position: "fixed",
      transform: "translateX(-50%)",
      zIndex: "2147483647",
    });
    document.body.appendChild(box);

    return box;
  }

  async function makeToken(): Promise<string | null> {
    let turnstile: TurnstileApi;

    try {
      turnstile = await loadApi();
    } catch {
      return null;
    }

    return new Promise<string | null>((resolve) => {
      const timer = setTimeout(() => finish(null), TOKEN_WAIT_MS);

      function finish(token: string | null) {
        clearTimeout(timer);
        deliver = null;
        resolve(token);
      }

      deliver = finish;

      try {
        if (widgetId === null) {
          widgetId = turnstile.render(container(), {
            appearance: "interaction-only",
            callback: (token: string) => deliver?.(token),
            "error-callback": () => {
              deliver?.(null);
              // Handled here; Turnstile need not log it.
              return true;
            },
            execution: "execute",
            "expired-callback": () => deliver?.(null),
            sitekey: siteKey,
          });
        } else if (used) {
          // A widget gives one token per run; reset it for the next.
          turnstile.reset(widgetId);
        }

        used = true;
        turnstile.execute(widgetId);
      } catch {
        finish(null);
      }
    });
  }

  function nextToken(): Promise<string | null> {
    const token = queue.then(makeToken, makeToken);

    queue = token;
    return token;
  }

  window.fetch = async (input, init) => {
    const url = new URL(
      input instanceof Request ? input.url : String(input),
      window.location.href,
    );
    const method =
      init?.method ?? (input instanceof Request ? input.method : "GET");

    if (
      url.origin !== window.location.origin ||
      !matches(protect, method, url.pathname)
    ) {
      return originalFetch(input, init);
    }

    const token = await nextToken();

    if (!token) {
      return originalFetch(input, init);
    }

    const headers = new Headers(
      init?.headers ?? (input instanceof Request ? input.headers : undefined),
    );

    headers.set(TOKEN_HEADER, token);

    return originalFetch(input, { ...init, headers });
  };
}
