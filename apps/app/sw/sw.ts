// The client app's service worker (docs/decisions/0043-client-app.md). It keeps
// the app's own files, so the app opens without a connection, as both apps'
// workers do (packages/web-kit/sw-shell.ts), and the last Home answer
// (GET /api/me), so the offline state can show the next visit. Nothing
// else is kept: no other API answer, and no photograph or document
// (./requests.ts). The build writes in MM_PRECACHE and MM_VERSION
// (packages/web-kit/pwa.ts).

import { askedAtOf, marked, serveTheShell, stamped } from "../../../packages/web-kit/sw-shell.ts";
import { listenForAlerts } from "./alerts.ts";
import { answerFor, HOME_PATH } from "./requests.ts";

declare const self: ServiceWorkerGlobalScope;
declare const MM_PRECACHE: readonly string[];
declare const MM_VERSION: string;

/** The app deletes this cache at logout and when the session has ended (apps/app/src/api.ts). */
const HOME = "mm-app-home";
/**
 * How long Home waits on the network before the kept copy is shown. A weak
 * signal that never answers is worse than none: the app would stay closed for
 * as long as the browser waits, which is minutes.
 */
const HOME_PATIENCE_MS = 3_000;

const noop = () => undefined;

serveTheShell(
  self,
  { prefix: "mm-app-shell-", version: MM_VERSION, files: MM_PRECACHE },
  (request) => answerFor(request, self.location.origin),
  home,
);

listenForAlerts(self);

// A Home kept by an earlier release can lack what this one reads, so a new release starts with none: the next Home
// that reaches the phone is kept again.
self.addEventListener("activate", (event) => {
  event.waitUntil(caches.delete(HOME));
});

/** Keeps `response` with when it was asked for, unless the copy kept was asked for later. */
async function keep(response: Response, askedAt: number): Promise<void> {
  const cache = await caches.open(HOME);
  const kept = await cache.match(HOME_PATH);
  if (kept === undefined || askedAtOf(kept) <= askedAt) await cache.put(HOME_PATH, stamped(response, askedAt));
}

/** The copies being kept, one after the other, so two answers at once end on the one asked for later. */
let keeping: Promise<void> = Promise.resolve();

/** Home from the network, and kept whenever it comes, even after the kept copy has been shown in its place. */
async function fetchHome(request: Request): Promise<Response> {
  const askedAt = Date.now();
  const response = await fetch(request);
  if (response.status === 200) {
    const copy = response.clone();
    const kept = keeping.then(() => keep(copy, askedAt));
    keeping = kept.catch(noop);
    await kept;
  }
  return response;
}

async function keptHome(): Promise<Response | null> {
  const kept = await caches.match(HOME_PATH, { cacheName: HOME });
  return kept === undefined ? null : marked(kept);
}

const patience = () =>
  new Promise<null>((resolve) => {
    setTimeout(() => {
      resolve(null);
    }, HOME_PATIENCE_MS);
  });

/**
 * Home from the network. With no network, or none that answers in time, the
 * kept copy, marked as such; with nothing kept, the network is all there is,
 * however long it takes.
 */
async function home(event: FetchEvent): Promise<Response> {
  const fromNetwork = fetchHome(event.request);
  event.waitUntil(fromNetwork.then(noop, noop));
  const inTime = await Promise.race([fromNetwork.catch(() => null), patience()]);
  if (inTime !== null) return inTime;
  return (await keptHome()) ?? fromNetwork.catch(() => Response.error());
}
