// A technician switched off on their page (apps/ops/src/technicians/TechnicianScreen.tsx): said to be off only where the
// roster read after it has them off, as an answer kept from an earlier press may be of a time before they were switched
// on again. Every name is made up.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { technicians } from "../../apps/ops/src/content/technicians.ts";
import { PageHead } from "../../apps/ops/src/frame/PageHead.tsx";
import { TechnicianScreen } from "../../apps/ops/src/technicians/TechnicianScreen.tsx";
import { RAVI, TECHNICIANS } from "../../e2e/ops/fixtures/technicians.ts";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { answered } from "./render-hook.ts";

const [IMRAN] = TECHNICIANS.technicians;
if (IMRAN === undefined) throw new Error("the fixture has no technician");
const OFF = {
  ...TECHNICIANS,
  technicians: TECHNICIANS.technicians.filter(({ id }) => id !== IMRAN.id),
  switched_off: [{ ...RAVI, id: IMRAN.id, name: IMRAN.name }],
};

const none = () => undefined;
const HEAD = { setSub: none, setOver: none, setHeading: none, setRecord: none, setRecordHead: none, aside: null };

let page: HTMLElement;
let actions: HTMLElement;
let root: Root;
/** What the roster answers once the switch is, or null for no answer. */
let after: object | null;

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  openDialogsAsJsdomCan();
  let isAsked = false;
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", (url) => {
      if (url.endsWith("/deactivate")) {
        isAsked = true;
        return Response.json({ visits: [] });
      }
      const roster = isAsked ? after : TECHNICIANS;
      if (url !== "/api/technicians" || roster === null) return Promise.reject(new TypeError("Failed to fetch"));
      return Response.json(roster);
    }),
  );
  page = document.body.appendChild(document.createElement("div"));
  actions = document.body.appendChild(document.createElement("div"));
  root = createRoot(page);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  actions.remove();
  vi.unstubAllGlobals();
});

const press = (words: string) =>
  act(async () => {
    const button = [...document.querySelectorAll("button")].find(
      (each) => (each.getAttribute("aria-label") ?? each.textContent) === words,
    );
    if (button === undefined) throw new Error(`no button "${words}"`);
    button.click();
    await answered();
  });

it.each([
  { roster: "has them off", now: OFF, isOff: true },
  { roster: "has them on still", now: TECHNICIANS, isOff: false },
  { roster: "has no answer", now: null, isOff: true },
])("says they are off unless the roster read after it has them on: it $roster", async ({ now, isOff }) => {
  after = now;
  await act(async () => {
    const screen = createElement(TechnicianScreen, { technicianId: IMRAN.id, tab: "hours" });
    root.render(createElement(PageHead, { value: { ...HEAD, actions } }, screen));
    await answered();
  });
  await press(technicians.head.edit);
  await press(technicians.switchOff.openLabel(IMRAN.name));
  await press(technicians.switchOff.confirm);
  await act(answered);
  expect(document.querySelector("dialog") === null).toBe(isOff);
  expect(document.body.textContent.includes(technicians.errors.unconfirmed)).toBe(!isOff);
});
