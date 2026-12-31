// Somebody in, as the client app finds out when it opens (apps/app/src/api.ts), for a test that draws one part without
// App: with nobody in, no write has Home read again.

import { vi } from "vitest";
import { api } from "../../apps/app/src/api.ts";
import { begin, me } from "./app-home-network.ts";
import { contractChecked } from "./contract-fetch.ts";

export async function somebodyIn(): Promise<void> {
  begin();
  vi.stubGlobal(
    "fetch",
    contractChecked("client", () => Response.json(me())),
  );
  await api.findHome();
  vi.unstubAllGlobals();
}
