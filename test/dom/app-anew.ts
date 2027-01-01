// The client app's own code, new, as a page just opened has it: nobody has been in on it, and what the last one counted
// is not its own.

// Loaded before any test's clock starts: the first load can outlast a test's limit.
import "../../apps/app/src/App.tsx";
import { vi } from "vitest";

export async function appAnew() {
  vi.resetModules();
  const { App } = await import("../../apps/app/src/App.tsx");
  const { api, leaveHome } = await import("../../apps/app/src/api.ts");
  const { useSession } = await import("../../apps/app/src/session.ts");
  return { App, api, leaveHome, useSession };
}
