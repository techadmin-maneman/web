// A phone's notifications for an app's alerts (docs/decisions/0250-guides-and-alerts.md; 0255-client-alerts-and-
// push.md): asked for when the person taps Turn on, then the browser's push subscription, made with the API's key and
// given to the API by the app's own route. Made again each time the app opens with notifications allowed, so an
// address the browser renewed reaches the API. The apps' pushes carry nothing: the service worker
// reads the alert from the API and shows it.

/** Whether the phone shows the alerts; "failed" is allowed but not subscribed, which Turn on tries again. */
export type OnThisPhone = "unsupported" | "off" | "on" | "blocked" | "failed";

/** Gives the subscription's address to the API, with whatever else of it the app's own route takes. */
export type GiveSubscription = (endpoint: string, subscription: PushSubscription) => Promise<{ readonly ok: boolean }>;

/** Whether this phone can show the alerts, and whether it has been allowed to. */
export function notificationsHere(): OnThisPhone {
  const able = "Notification" in window && "serviceWorker" in navigator && "PushManager" in window;
  if (!able || !import.meta.env.PROD) return "unsupported";
  if (Notification.permission === "granted") return "on";
  return Notification.permission === "denied" ? "blocked" : "off";
}

/** A base64url key's bytes. */
function bytesOf(key: string): Uint8Array {
  const base64 = key.replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "=")), (char) => char.charCodeAt(0));
}

/** Whether a subscription was made with this key: one made with a key since replaced takes no pushes. */
function madeWith(held: ArrayBuffer | null, key: string): boolean {
  if (held === null) return false;
  const [a, b] = [new Uint8Array(held), bytesOf(key)];
  return a.length === b.length && a.every((byte, index) => byte === b[index]);
}

/** One change to the browser's one subscription at a time, over every window of the app; without a lock, at once. */
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const { locks }: Partial<Navigator> = navigator;
  return locks === undefined ? work() : locks.request("mm-push", work);
}

/**
 * The browser's subscription for this phone, made anew if it has none or one with an old key, given to the API. None is
 * begun or given where `isIn`, asked as its turn comes, says nobody is signed in any more.
 */
export async function keepSubscription(
  key: string,
  give: GiveSubscription,
  isIn: () => boolean = () => true,
): Promise<boolean> {
  const { pushManager } = await navigator.serviceWorker.ready;
  const kept = await inTurn(async () => {
    if (!isIn()) return null;
    const held = await pushManager.getSubscription();
    if (held !== null && madeWith(held.options.applicationServerKey, key)) return held;
    await held?.unsubscribe();
    return pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  });
  // Given outside its turn: an answer that waits a minute never holds up a sign out.
  return kept !== null && (await give(kept.endpoint, kept)).ok;
}

/** Ends the browser's subscription, so nothing more reaches this phone, where nobody is signed in as its turn comes. */
export async function endSubscription(isIn: () => boolean): Promise<void> {
  if (!("serviceWorker" in navigator && "PushManager" in window)) return;
  const { pushManager } = await navigator.serviceWorker.ready;
  await inTurn(async () => {
    if (!isIn()) await (await pushManager.getSubscription())?.unsubscribe();
  });
}

/** Asks the phone to show alerts, from the person's tap, and subscribes once allowed. */
export async function turnOnNotifications(
  key: string,
  give: GiveSubscription,
  isIn?: () => boolean,
): Promise<OnThisPhone> {
  try {
    const answer = await Notification.requestPermission();
    if (answer !== "granted") return answer === "denied" ? "blocked" : "off";
    return (await keepSubscription(key, give, isIn)) ? "on" : "failed";
  } catch {
    // The push service refused, or the API could not be reached.
    return "failed";
  }
}
