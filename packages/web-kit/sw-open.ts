// Where a tap on a notification goes, for the three apps' service workers: the window already open, sent to the page the
// notification is about. Sending it loads it again, so the page is asked first, and one in the middle of something
// (./mid-act.ts, which answers) is left as it is. Bundled into each sw.js at build time: it imports nothing, as
// ./sw-shell.ts does.

/** What a page is asked before it is sent elsewhere, with the port to answer on: true where it may be. */
export const MAY_LEAVE = "mm-may-leave";

/** A phone wakes a page it put to sleep before the page can answer. One that has not by then is not running our code. */
const ANSWERS_WITHIN_MS = 3000;

function mayLeave(page: WindowClient): Promise<boolean> {
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    const giveUp = setTimeout(() => {
      resolve(true);
    }, ANSWERS_WITHIN_MS);
    port1.onmessage = ({ data }) => {
      clearTimeout(giveUp);
      resolve(data !== false);
    };
    page.postMessage({ kind: MAY_LEAVE }, [port2]);
  });
}

/**
 * Opens `path` in the app's window, or in a new one with none open. A window that must not be left is brought to the front
 * and no more; `beside`, as at a desk, it is left where it is and `path` opens in a window of its own.
 */
export async function openAt(
  worker: ServiceWorkerGlobalScope,
  path: string,
  { beside = false }: { readonly beside?: boolean } = {},
): Promise<void> {
  const open = await worker.clients.matchAll({ type: "window", includeUncontrolled: true });
  const app = open.find((client) => new URL(client.url).origin === worker.location.origin);
  // The browser lets one tap open or bring forward one window, so a desk's is asked before either.
  if (app === undefined || (beside && !(await mayLeave(app)))) {
    await worker.clients.openWindow(path);
    return;
  }
  await app.focus();
  if (!beside && !(await mayLeave(app))) return;
  // A window the worker does not control yet cannot be sent elsewhere; a new one opens instead.
  await app.navigate(path).catch(() => worker.clients.openWindow(path));
}
