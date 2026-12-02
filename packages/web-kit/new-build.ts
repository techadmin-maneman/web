// Whether a release went out since this page loaded (docs/decisions/0350-the-consoles-speed.md): the build the host now
// serves, read from its build.json (scripts/build/app-vite-config.ts), against the one this page runs. A page told so
// loads afresh at its next move, rather than ask later for files the release removed.

import { pageBuild } from "./build.ts";

/** How often an open page asks, besides each time it comes back into view. */
const EVERY_MS = 2 * 60_000;

/** The commit the host serves now; null where it could not be read, offline or with Access's sign-in lapsed. */
async function servedBuild(): Promise<string | null> {
  try {
    const response = await fetch("/build.json", { cache: "no-store", credentials: "same-origin", redirect: "manual" });
    if (!response.ok) return null;
    const body = (await response.json()) as { version?: unknown };
    return typeof body.version === "string" ? body.version : null;
  } catch {
    return null;
  }
}

/**
 * Calls `onNewBuild` once, when the host serves another build than this page's. Returns what stops the watch.
 * `served` reads the host's build, its build.json unless a test gives another.
 */
export function watchBuild(onNewBuild: () => void, served: () => Promise<string | null> = servedBuild): () => void {
  const mine = pageBuild();
  if (mine === null || mine === "unversioned") return () => undefined;
  let told = false;
  const look = async () => {
    if (told || document.visibilityState !== "visible") return;
    const now = await served();
    if (now === null || now === mine) return;
    told = true;
    onNewBuild();
  };
  const onLook = () => {
    void look();
  };
  const timer = window.setInterval(onLook, EVERY_MS);
  document.addEventListener("visibilitychange", onLook);
  return () => {
    window.clearInterval(timer);
    document.removeEventListener("visibilitychange", onLook);
  };
}
