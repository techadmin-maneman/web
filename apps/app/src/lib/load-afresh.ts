// The app loaded again from its start, at Home or the login: nothing of the page before it is kept. The service worker
// answers it with no signal too (apps/app/sw/sw.ts).

export function loadAfresh(): void {
  window.location.replace("/");
}
