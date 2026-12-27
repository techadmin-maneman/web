// The console's service worker (docs/decisions/0388-every-message-in-the-chat.md): it shows a push for a message
// waiting on us (./notice.ts) on a device its owner turned the alerts on for, and a tap opens the chat. It keeps
// nothing and answers no request, so the console is read from the network as ever and nothing about a client reaches
// the device's disk.

import { openAt } from "../../../packages/web-kit/sw-open.ts";
import { noticeOf, pageOf, type Notice } from "./notice.ts";

declare const self: ServiceWorkerGlobalScope;

// A new build takes over at once: it holds nothing for the old one to hand over.
self.addEventListener("install", () => {
  void self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

/** What the push says; null for one that says nothing, or nothing to be read. */
function saidBy(event: PushEvent): unknown {
  try {
    return event.data?.json() ?? null;
  } catch {
    return null;
  }
}

async function show({ title, body, tag, open }: Notice): Promise<void> {
  // Ringing again is the point of the same chat's next push, which would otherwise take the last one's place unheard.
  // `renotify` is in the Notifications standard, not yet in TypeScript's WebWorker types.
  const options: NotificationOptions & { readonly renotify: boolean } = {
    body,
    tag,
    renotify: true,
    icon: "/icon-192.png",
    data: { open },
  };
  await self.registration.showNotification(title, options);
}

self.addEventListener("push", (event) => {
  event.waitUntil(show(noticeOf(saidBy(event))));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(openAt(self, pageOf(event.notification.data as Partial<Notice> | null), { beside: true }));
});
