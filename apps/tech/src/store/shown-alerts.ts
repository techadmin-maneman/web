// The alerts the phone shows on its lock screen, as the app reaches them: the service worker shows them (../../sw/sw.ts).

/** Closes each that opens the visit, which leads to its client's door. The one that says it went opens the inbox. */
export async function closeAlertsOf(jobId: string): Promise<void> {
  if (!("serviceWorker" in navigator)) return;
  const registration = await navigator.serviceWorker.getRegistration();
  for (const shown of (await registration?.getNotifications()) ?? []) {
    if ((shown.data as { readonly open?: unknown } | null)?.open === `/jobs/${jobId}`) shown.close();
  }
}
