// Download under an opened photograph (apps/app/src/photos/PhotoSheet.tsx), on an iPhone: through its share sheet where the
// browser takes files there, and the file's own link in one that has no share sheet, or none for files.

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { photos } from "../../apps/app/src/content.ts";
import { PhotoSheet } from "../../apps/app/src/photos/PhotoSheet.tsx";
import { contractChecked } from "./contract-fetch.ts";
import { historySettled, openDialogsAsJsdomCan } from "./dialogs.ts";

const photo = {
  link: { url: "/api/photos/file/abc", expires_at: "2027-08-22T10:00:00.000Z" },
  alt: "Front, after the visit, 22 Aug 2027",
  title: "Front · 22 Aug 2027",
  fileName: "mane-man-front.jpg",
};
const relink = { reload: vi.fn() } as unknown as Parameters<typeof PhotoSheet>[0]["relink"];

let close: () => void = () => undefined;
beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  openDialogsAsJsdomCan();
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X)");
  const photograph = () => new Response(new Blob(["photo"], { type: "image/jpeg" }));
  vi.stubGlobal("fetch", contractChecked("client", photograph));
});
afterEach(async () => {
  close();
  await historySettled();
  Reflect.deleteProperty(navigator, "canShare");
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** The sheet, once the file it would share has come. */
async function opened() {
  const page = document.createElement("div");
  document.body.append(page);
  const root = createRoot(page);
  close = () => {
    act(() => {
      root.unmount();
    });
    page.remove();
  };
  await act(async () => {
    root.render(createElement(PhotoSheet, { photo, onClose: () => undefined, relink }));
    await new Promise((done) => setTimeout(done, 20));
  });
  return [...page.querySelectorAll("a, button")].find((each) => each.textContent === photos.download);
}

it.each([
  ["has no canShare", undefined, "A"],
  ["shares no files", () => false, "A"],
  ["shares files", () => true, "BUTTON"],
])("is there in a browser that %s", async (_, canShare, tag) => {
  if (canShare !== undefined) Object.defineProperty(navigator, "canShare", { configurable: true, value: canShare });
  expect((await opened())?.tagName).toBe(tag);
});
