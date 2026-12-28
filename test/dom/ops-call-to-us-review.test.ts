// A call somebody made to us, on the page where it is reviewed (apps/ops/src/calls/CallScreen.tsx): what it came to, and
// whose words are whose where they gave no name. Every person and word is made up.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CallScreen } from "../../apps/ops/src/calls/CallScreen.tsx";
import { PageHead, type RecordHead } from "../../apps/ops/src/frame/PageHead.tsx";
import { NOW, plain, settle } from "./ops-call-fixtures.ts";
import { server, serveCall } from "./ops-call-server.ts";

let page: HTMLDivElement;
let root: Root;
let head: RecordHead | undefined;
beforeEach(() => {
  vi.useFakeTimers({ now: new Date(NOW), toFake: ["Date"] });
  serveCall();
  page = document.body.appendChild(document.createElement("div"));
  root = createRoot(page);
});
afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const HEAD = {
  ...{ setSub: () => undefined, setOver: () => undefined, setRecord: () => undefined, setHeading: () => undefined },
  setRecordHead: (next: RecordHead | undefined) => {
    head = next;
  },
  ...{ aside: null, actions: null },
};

it("says what a call to us came to, and goes by the number of a caller who gave no name", async () => {
  const toUs = { passed: null, told_problem: true, new_lead: true };
  server.call = { ...server.call, person: "", mobile: "+919810000062", to_us: toUs };
  act(() => {
    root.render(createElement(PageHead, { value: HEAD }, createElement(CallScreen, { callId: "c-1" })));
  });
  await settle();
  expect(plain(head?.facts.at(-1))).toBe("Told us of a problem");
  const whose = [...page.querySelectorAll("dt")].map((who) => plain(who.textContent));
  expect(whose.slice(0, 2)).toEqual(["Asha", "+91 98100 00062"]);
});
