// This device's alerts for the messages waiting on us (docs/decisions/0388-every-message-in-the-chat.md), through the
// console's own route and the apps' shared steps (packages/web-kit/web-push.ts). The console's service worker is
// registered only here, on a device someone turns the alerts on for, so a laptop that never does keeps none.

import * as webPush from "@maneman/web-kit/web-push";
import { api } from "../api.ts";

export type { OnThisPhone } from "@maneman/web-kit/web-push";
export { notificationsHere } from "@maneman/web-kit/web-push";

/** The device's address with its own keys, which seal a push's words for it alone. */
const give: webPush.GiveSubscription = async (endpoint, subscription) => {
  const { p256dh, auth } = subscription.toJSON().keys ?? {};
  if (p256dh === undefined || auth === undefined) return { ok: false };
  return api.messageAlertsPhone({ endpoint, p256dh, auth });
};

/** Asks this device to show the alerts, from the person's tap: the worker is registered as the browser asks. */
export async function turnOnMessageAlerts(key: string): Promise<webPush.OnThisPhone> {
  // Both start within the tap, which an iPhone asks of a request to show notifications.
  const registering = navigator.serviceWorker.register("/sw.js");
  const asked = webPush.turnOnNotifications(key, give);
  try {
    await registering;
  } catch {
    return "failed";
  }
  return asked;
}

/** This device takes no more of them: the browser lets its address go, then the API is told of it. */
export async function turnOffMessageAlerts(): Promise<void> {
  const registration = await navigator.serviceWorker.getRegistration("/");
  const subscription = await registration?.pushManager.getSubscription();
  if (subscription === null || subscription === undefined) return;
  // First, so it rings no more though the page is closed here: not told, the API lets the address go as its next push
  // finds it gone.
  await subscription.unsubscribe().catch(() => false);
  await api.messageAlertsPhoneOff(subscription.endpoint);
}

/**
 * A device whose alerts are allowed subscribes again as the console opens, so a renewed address reaches us; its worker
 * registered again where the browser let it go.
 */
export async function keepMessageAlerts(key: string): Promise<void> {
  if ((await navigator.serviceWorker.getRegistration("/")) === undefined)
    await navigator.serviceWorker.register("/sw.js");
  await webPush.keepSubscription(key, give);
}
