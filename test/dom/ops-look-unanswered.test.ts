// A call that only looks, sent as a POST, and got no answer (packages/web-kit/api.ts): the page says the signal went and
// asks again, never that something may have gone through. Here opening a client's photographs
// (apps/ops/src/clients/Photos.tsx), what a launch would send (apps/ops/src/areas/Waiting.tsx) and what a cancel gives
// back (apps/ops/src/clients/CancelVisit.tsx); the search on Clients is in ops-client-search.test.ts.

import { act, createElement, Fragment } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useLaunch } from "../../apps/ops/src/areas/Waiting.tsx";
import { CancelVisit } from "../../apps/ops/src/clients/CancelVisit.tsx";
import { Photos, usePhotos } from "../../apps/ops/src/clients/Photos.tsx";
import { clients } from "../../apps/ops/src/content.ts";
import { OFFLINE, UNCONFIRMED } from "../../apps/ops/src/content/common.ts";
import { PHOTOS } from "../../e2e/ops/fixtures/clients.ts";
import { AREAS } from "../../e2e/ops/fixtures/waitlist.ts";
import { SAID, withoutRetry } from "../../packages/ui/words.ts";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { drawMessages } from "./draw-messages.ts";
import { answered } from "./render-hook.ts";

const CLIENT = "11111111-1111-4111-8111-111111111119";
const VISIT = "22222222-2222-4222-8222-222222222229";
const MARK_LIVE = "Mark live";

drawMessages();
openDialogsAsJsdomCan();

let page: HTMLElement;
let root: Root;
/** Each look as it went, by its path; none is answered. */
let looks: string[];

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  looks = [];
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", (url, init) => {
      if (init.method === "GET") return Response.json(PHOTOS);
      looks.push(new URL(url, "https://ops.maneman.test").pathname);
      return Promise.reject(new TypeError("Failed to fetch"));
    }),
  );
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  vi.unstubAllGlobals();
});

function ClientPhotos() {
  return createElement(Photos, { photos: usePhotos(CLIENT), name: "Rohan Mehta" });
}

function Launch() {
  const { preview, refusal } = useLaunch("2026-12-31", () => undefined);
  const [area] = AREAS.areas;
  return createElement(
    Fragment,
    null,
    createElement("button", { onClick: () => area !== undefined && void preview(area) }, MARK_LIVE),
    refusal,
  );
}

const Terms = () => createElement(CancelVisit, { visitId: VISIT, name: "Rohan Mehta", onClose: () => undefined });

const press = async (words: string) => {
  const found = [...document.querySelectorAll("button")].find(({ textContent }) => textContent.trim() === words);
  if (found === undefined) throw new Error(`no button "${words}" in: ${document.body.textContent}`);
  act(() => {
    found.click();
  });
  await answered();
};
const says = (words: string) => document.body.textContent.replaceAll("\u00a0", " ").includes(words);

it.each([
  ["opening a client's photographs", ClientPhotos, clients.photos.open, `/api/clients/${CLIENT}/photos/view`],
  ["what a launch would send", Launch, MARK_LIVE, "/api/pincodes/400050/launch"],
  ["what a cancel gives back", Terms, null, `/api/visits/${VISIT}/cancel`],
])("%s, with no answer, is offline and can be asked again", async (_what, Screen, opens, path) => {
  act(() => {
    root.render(createElement(Screen));
  });
  await answered();
  if (opens !== null) await press(opens);
  await answered();
  expect([says(withoutRetry(OFFLINE, SAID.again)), says(UNCONFIRMED)]).toEqual([true, false]);
  await press(SAID.again);
  await answered();
  expect(looks).toEqual([path, path]);
});
