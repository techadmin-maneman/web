// The client app's service worker (docs/decisions/0043-client-app.md). It keeps
// the app's own files, so the app opens without a connection, as both apps'
// workers do (packages/web-kit/sw-shell.ts), and the last Home answer
// (GET /api/me), so the offline state can show the next visit. Nothing
// else is kept: no other API answer, and no photograph or document
// (./requests.ts). The build writes in MM_PRECACHE and MM_VERSION
// (packages/web-kit/pwa.ts).

import { marked, serveTheShell } from "../../../packages/web-kit/sw-shell.ts";
import { listenForAlerts } from "./alerts.ts";
import { answerFor, HOME_PATH } from "./requests.ts";

declare const self: ServiceWorkerGlobalScope;
declare const MM_PRECACHE: readonly string[];
declare const MM_VERSION: string;

/** The app deletes this cache at logout, once the session has ended, and as Home changes (apps/app/src/api.ts). */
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

/** How many times Home was asked for, and the last of them to be kept. A worker stopped since had none on its way. */
let [asked, newest] = [0, 0];

/**
 * Home from the network, and kept whenever it comes, even after the kept copy has been shown in its place. The page
 * waits for no keeping, which a phone with no room refuses.
 */
async function fetchHome(event: FetchEvent): Promise<Response> {
  asked += 1;
  const mine = asked;
  // Opened before Home is asked for: once the app has deleted that cache, what is put in it goes with it, so an answer
  // from before a logout, or before what the client did since, is never kept.
  const cache = await caches.open(HOME).catch(() => null);
  const response = await fetch(event.request);
  // One asked for before the Home kept now is of the last session, not of the one that Home is of.
  if (response.status === 401 && mine > newest) await caches.delete(HOME).catch(noop);
  if (response.status !== 200) return response;
  // Whole, and Home: one that stalls or breaks off half way is no answer.
  await response.clone().json();
  if (cache !== null && mine > newest) {
    newest = mine;
    event.waitUntil(cache.put(HOME_PATH, response.clone()).catch(noop));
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
  const fromNetwork = fetchHome(event);
  event.waitUntil(fromNetwork.then(noop, noop));
  const inTime = await Promise.race([fromNetwork.catch(() => null), patience()]);
  if (inTime !== null) return inTime;
  return (await keptHome()) ?? fromNetwork.catch(() => Response.error());
}
