// The dispatch board's place in the address (apps/ops/src/dispatch/address.ts): a link opens the board on a week and
// a visit, with the visit's drawer open, and the address keeps the week, the city, the search and the open visit as
// ops change them. Links from Tasks landed on this week's bare board, and Back from a client reset it.

import { act, createElement, Fragment } from "react";
import { CLOSE } from "../../apps/ops/src/content/common.ts";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DispatchScreen } from "../../apps/ops/src/dispatch/DispatchScreen.tsx";
import { PageHead } from "../../apps/ops/src/frame/PageHead.tsx";
import { CityPicker } from "../../apps/ops/src/frame/City.tsx";
import { ROUTE_NEEDS } from "../../src/policy/console-routes.ts";
import * as opsCopy from "../../apps/ops/src/content.ts";
import { BOARD } from "../../e2e/ops/fixtures/dispatch.ts";
import { answered } from "./render-hook.ts";
import { contractChecked } from "./contract-fetch.ts";
import { drawMessages } from "./draw-messages.ts";

const ROHIT = BOARD.technicians[0]?.days[0]?.blocks[0]?.appointment_id ?? "";
const IN_THE_TRAY = BOARD.unassigned[1]?.appointment_id ?? "";
const NOWHERE = "79000000-0000-4000-8000-000000000001";

let page: HTMLElement;
let root: Root;
let reads: string[];

drawMessages();

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  // jsdom draws a <dialog> but cannot open one as a modal, and lays nothing out to scroll to.
  Reflect.set(HTMLDialogElement.prototype, "showModal", function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  });
  Reflect.set(HTMLDialogElement.prototype, "close", function (this: HTMLDialogElement) {
    this.removeAttribute("open");
  });
  Reflect.set(Element.prototype, "scrollIntoView", () => undefined);
  reads = [];
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", (input: string | Request) => {
      const address = new URL(typeof input === "string" ? input : input.url, "https://ops.maneman.test");
      reads.push(`${address.pathname}${address.search}`);
      if (address.pathname === "/api/dispatch") return Promise.resolve(Response.json(BOARD));
      // Who is signed in: on a laptop, the Staff list not enforced, so every action is shown; and the cities served,
      // which the header's picker offers.
      if (address.pathname === "/api/whoami") {
        return Promise.resolve(
          Response.json({
            signed_in_as: "ops@localhost",
            sign_out: null,
            staff: {
              enforced: false,
              listed: false,
              roles: [],
              may_call: Object.keys(ROUTE_NEEDS),
            },
            cities: ["Gurgaon", "Delhi"],
            every_city: true,
          }),
        );
      }
      return Promise.resolve(Response.json({ error: { code: "internal_error", request_id: "r" } }, { status: 500 }));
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
  controls.remove();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

async function settle() {
  await answered();
}

/** Where the board's head draws its controls, as the frame does at the head's right. */
let controls: HTMLElement;

async function openAt(path: string) {
  window.history.replaceState(null, "", path);
  controls = document.createElement("div");
  document.body.append(controls);
  act(() => {
    // The board beside the header's city picker, which narrows it (ADR 0225), in a head with room for its controls.
    const head = {
      setSub: () => undefined,
      setOver: () => undefined,
      setRecord: () => undefined,
      setHeading: () => undefined,
      setRecordHead: () => undefined,
      actions: controls,
      aside: null,
    };
    root.render(
      createElement(
        PageHead.Provider,
        { value: head },
        createElement(Fragment, null, createElement(CityPicker), createElement(DispatchScreen)),
      ),
    );
  });
  await settle();
  await settle();
}

const asked = () => Object.fromEntries(new URLSearchParams(window.location.search));
/** The drawer stands in the page's body, over the board. */
const drawer = () => document.querySelector<HTMLElement>("dialog[open]");

function press(name: string, within: ParentNode = page) {
  const found = [...within.querySelectorAll("button")].find(
    (each) => each.textContent.trim() === name || each.getAttribute("aria-label") === name,
  );
  if (found === undefined) throw new Error(`No button "${name}" in: ${page.textContent}`);
  act(() => {
    found.click();
  });
}

/** As a person does: React hears a change only through the control's own value setter. */
function choose(control: HTMLInputElement | HTMLSelectElement, value: string) {
  const prototype = control instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  act(() => {
    Reflect.set(prototype, "value", value, control);
    control.dispatchEvent(new Event(control instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
  });
}

describe("the dispatch board’s place in the address", () => {
  it("opens on the week a link asks for, with the visit’s drawer open", async () => {
    await openAt(`/dispatch?from=2025-09-19&visit=${ROHIT}`);

    expect(reads).toContain("/api/dispatch?from=2025-09-19");
    expect(drawer()?.querySelector("h2")?.textContent).toBe("Rohit Malhotra");
    expect(asked()).toEqual({ from: "2025-09-19", visit: ROHIT });
  });

  it("keeps the week, the city, the search and the open visit as ops change them", async () => {
    await openAt("/dispatch?from=2025-09-19");

    // Each box by its label, as a person finds it: the ids are the field's own.
    const boxFor = (words: string) => {
      const label = [...page.querySelectorAll("label")].find((each) => each.textContent.trim() === words);
      return label === undefined ? null : document.getElementById(label.htmlFor);
    };
    const find = boxFor(opsCopy.dispatch.tools.find) as HTMLInputElement | null;
    if (find === null) throw new Error(`No search in: ${page.textContent}`);
    press(opsCopy.shell.city.label(opsCopy.tables.allCities));
    // The list's own file comes as it is first opened.
    await vi.waitFor(async () => {
      await settle();
      press("Delhi");
    });
    choose(find, "Rohit");
    expect(asked()).toEqual({ from: "2025-09-19", city: "Delhi", find: "Rohit" });

    await settle();
    press("Next week", controls);
    expect(asked()).toEqual({ from: "2025-09-26", city: "Delhi", find: "Rohit" });

    await settle();
    const block = page.querySelector<HTMLButtonElement>(`[data-appointment="${ROHIT}"]`);
    act(() => {
      block?.click();
    });
    expect(asked()).toMatchObject({ visit: ROHIT });
    const open = drawer();
    if (open === null) throw new Error("The drawer did not open");
    press(CLOSE, open);
    expect(asked()).toEqual({ from: "2025-09-26", city: "Delhi", find: "Rohit" });

    // Every city again, for the tests after this one.
    press(opsCopy.shell.city.label("Delhi"));
    await settle();
    press(opsCopy.tables.allCities);
  });

  it("opens the drawer of a visit still in the tray, and gives it back the keyboard when it closes", async () => {
    await openAt(`/dispatch?from=2025-09-19&visit=${IN_THE_TRAY}`);

    expect(drawer()).not.toBeNull();
    press(CLOSE, drawer() ?? page);
    await settle();
    expect(drawer()).toBeNull();
    expect(document.activeElement?.getAttribute("data-appointment")).toBe(IN_THE_TRAY);
    expect(document.querySelector("[role=alert]")).toBeNull();
  });

  it("says so when the visit a link asks for is not on the board", async () => {
    await openAt(`/dispatch?from=2025-09-19&visit=${NOWHERE}`);

    expect(drawer()).toBeNull();
    expect(document.querySelector("[data-messages] [role=alert]")?.textContent).toContain(
      "That visit isn’t on this board.",
    );
  });

  describe("on a phone, where the drawer has an entry of its own in the history", () => {
    beforeEach(() => {
      vi.stubGlobal("matchMedia", (query: string) => ({
        matches: query.includes("max-width"),
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      }));
    });

    const back = async () => {
      const landed = new Promise((resolve) => {
        window.addEventListener("popstate", resolve, { once: true });
      });
      await act(async () => {
        window.history.back();
        await landed;
      });
    };

    it("names the visit still, once Back has left the client opened from its drawer", async () => {
      await openAt("/dispatch?from=2025-09-19");
      act(() => {
        [...page.querySelectorAll("button")].find((each) => each.textContent.includes("Rohit M."))?.click();
      });
      const client = drawer()?.querySelector<HTMLAnchorElement>('a[href^="/clients/"]');
      act(() => {
        client?.click();
      });
      expect(window.location.pathname).toMatch(/^\/clients\//);
      await back();
      expect(window.location.pathname).toBe("/dispatch");
      expect(asked()).toEqual({ from: "2025-09-19", visit: ROHIT });
    });

    it.each([
      [
        "its cross",
        async () => {
          press(CLOSE, drawer() ?? page);
          await settle();
        },
      ],
      ["Back", back],
    ])("names no visit once the drawer a link opened is closed by %s", async (_, close) => {
      await openAt(`/dispatch?from=2025-09-19&visit=${ROHIT}`);
      expect(window.history.state).not.toBeNull();
      await close();
      await vi.waitFor(() => {
        expect(window.history.state).toBeNull();
      });
      expect(drawer()).toBeNull();
      expect(asked()).toEqual({ from: "2025-09-19" });
    });
  });
});
