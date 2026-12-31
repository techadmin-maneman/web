// The name the app's login gives its browser (apps/app/src/lib/browser-name.ts): one the API takes, given once.

import { afterEach, expect, it, vi } from "vitest";
import { nameBrowser } from "../../apps/app/src/lib/browser-name.ts";

afterEach(() => {
  vi.restoreAllMocks();
});

it("gives a name the API takes, and leaves one that is there", () => {
  let kept = "other=1";
  const written = vi.fn((cookie: string) => {
    kept += `; ${cookie.split(";")[0] ?? ""}`;
  });
  vi.spyOn(document, "cookie", "get").mockImplementation(() => kept);
  vi.spyOn(document, "cookie", "set").mockImplementation(written);
  nameBrowser();
  nameBrowser();
  expect(written.mock.calls).toEqual([
    [
      expect.stringMatching(
        /^__Host-mm_browser=[A-Za-z0-9_-]{43}; Path=\/; Secure; SameSite=Lax; Max-Age=34560000$/,
      ) as string,
    ],
  ]);
});
