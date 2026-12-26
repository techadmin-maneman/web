// The building search on the client app's address form and on the console's given address: only typing asks
// Google. A building chosen from the list is not searched for again, so its list stays shut over the fields below
// and the pick costs no second request.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Address } from "../../apps/app/src/api.ts";
import { AddressForm } from "../../apps/app/src/profile/AddressForm.tsx";
import { GivenAddressForm } from "../../apps/ops/src/clients/GivenAddress.tsx";
import { contractChecked } from "./contract-fetch.ts";

const SUNRISE_GREENS = { place_id: "place-1", primary: "Sunrise Greens", secondary: "Sector 65, Gurugram" };
/** Longer than the search's own pause after typing. */
const WELL_PAST_THE_PAUSE = 1000;

let page: HTMLElement;
let root: Root;
let searched: string[];

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  searched = [];
  // The app's form asks /api/address/suggestions, the console's /api/clients/{id}/address/suggestions.
  const surfaceOf = (path: string) => (path.startsWith("/api/clients/") ? "ops" : "client");
  vi.stubGlobal(
    "fetch",
    contractChecked(surfaceOf, (_url: string, init: { body: string }) => {
      const sent = JSON.parse(init.body) as { q: string };
      searched.push(sent.q);
      return Promise.resolve(Response.json({ suggestions: [SUNRISE_GREENS], attribution: "Google Maps" }));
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
  vi.useRealTimers();
});

function show(form: React.ReactElement) {
  act(() => {
    root.render(form);
  });
}

function searchBox(): HTMLInputElement {
  const input = page.querySelector<HTMLInputElement>('[role="combobox"]');
  if (input === null) throw new Error("No building search on the page.");
  return input;
}

const listShown = () => searchBox().getAttribute("aria-expanded") === "true";

/** As a keystroke does: React hears a change only through the input's own value setter. */
function type(text: string) {
  const input = searchBox();
  act(() => {
    Reflect.set(HTMLInputElement.prototype, "value", text, input);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function wait(milliseconds: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(milliseconds);
  });
}

function chooseFirstSuggestion() {
  const option = page.querySelector('[role="option"]');
  if (option === null) throw new Error("No suggestion to choose.");
  act(() => {
    option.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
  });
}

async function typeThenChoose() {
  type("Sun");
  type("Sunr");
  type("Sunrise");
  expect(searched).toEqual([]);

  await wait(WELL_PAST_THE_PAUSE);
  expect(searched).toEqual(["Sunrise"]);
  expect(listShown()).toBe(true);

  chooseFirstSuggestion();
  expect(searchBox().value).toBe("Sunrise Greens");
  expect(listShown()).toBe(false);

  await wait(WELL_PAST_THE_PAUSE);
}

describe("the client app’s building search", () => {
  it("asks once typing pauses, and not again for the building chosen", async () => {
    show(createElement(AddressForm, { address: null, saveLabel: "Save", onSaved: () => undefined }));

    await typeThenChoose();

    expect(searched).toEqual(["Sunrise"]);
    expect(listShown()).toBe(false);
  });

  it("closes its list as the box is left", async () => {
    show(createElement(AddressForm, { address: null, saveLabel: "Save", onSaved: () => undefined }));
    act(() => {
      searchBox().focus();
    });
    type("Sunrise");
    await wait(WELL_PAST_THE_PAUSE);
    expect(listShown()).toBe(true);
    act(() => {
      searchBox().blur();
    });
    expect(listShown()).toBe(false);
  });

  it.each([
    ["before typing pauses", 100, []],
    ["before the answer comes", 350, ["Sunrise"]],
  ])("stays shut where the box is left %s, and asks as it is come back to", async (_, left, asked) => {
    let answer: () => void = () => undefined;
    vi.stubGlobal(
      "fetch",
      contractChecked("client", (_url: string, init: { body: string }) => {
        searched.push((JSON.parse(init.body) as { q: string }).q);
        return new Promise((resolve) => {
          answer = () => {
            resolve(Response.json({ suggestions: [SUNRISE_GREENS], attribution: "Google Maps" }));
          };
        });
      }),
    );
    show(createElement(AddressForm, { address: null, saveLabel: "Save", onSaved: () => undefined }));
    const press = (does: "focus" | "blur") => {
      act(() => {
        searchBox()[does]();
      });
    };
    press("focus");
    type("Sunrise");
    await wait(left);
    press("blur");
    answer();
    await wait(WELL_PAST_THE_PAUSE);
    expect(searched).toEqual(asked);
    expect(listShown()).toBe(false);
    press("focus");
    answer();
    await wait(WELL_PAST_THE_PAUSE);
    expect(searched).toEqual([...asked, "Sunrise"]);
    expect(listShown()).toBe(true);
  });

  it("shows its list again as the box is come back to, but not one closed by Escape", async () => {
    show(createElement(AddressForm, { address: null, saveLabel: "Save", onSaved: () => undefined }));
    const press = (does: "focus" | "blur") => {
      act(() => {
        searchBox()[does]();
      });
    };
    press("focus");
    type("Sunrise");
    await wait(WELL_PAST_THE_PAUSE);
    press("blur");
    press("focus");
    expect(listShown()).toBe(true);
    act(() => {
      searchBox().dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    press("blur");
    press("focus");
    expect(listShown()).toBe(false);
    expect(searched).toEqual(["Sunrise"]);
  });

  it("asks nothing of words the box no longer holds, filled again while it was left", async () => {
    show(createElement(AddressForm, { address: null, saveLabel: "Save", onSaved: () => undefined }));
    act(() => {
      searchBox().focus();
    });
    type("Sunrise");
    act(() => {
      searchBox().blur();
    });
    Reflect.set(HTMLInputElement.prototype, "value", "Rose Villa", searchBox());
    act(() => {
      searchBox().focus();
    });
    await wait(WELL_PAST_THE_PAUSE);
    expect(searched).toEqual([]);
    expect(listShown()).toBe(false);
  });

  it("does not search for the building an address already has when the form opens", async () => {
    const address: Address = {
      line1: "Sunrise Greens",
      line2: null,
      locality: "Sector 65",
      city: "Gurugram",
      pincode: "122102",
      access_notes: null,
      building: "Sunrise Greens",
      flat: "1204",
      floor: null,
      tower: null,
      landmark: null,
      place_id: "place-1",
    };
    show(createElement(AddressForm, { address, saveLabel: "Save", onSaved: () => undefined }));

    await wait(WELL_PAST_THE_PAUSE);

    expect(searched).toEqual([]);
    expect(listShown()).toBe(false);
  });
});

describe("the console’s building search, for an address given on the phone", () => {
  it("asks once typing pauses, and not again for the building chosen", async () => {
    show(
      createElement(GivenAddressForm, {
        clientId: "client-1",
        address: null,
        onSaved: () => undefined,
        onCancel: () => undefined,
      }),
    );

    await typeThenChoose();

    expect(searched).toEqual(["Sunrise"]);
    expect(listShown()).toBe(false);
  });
});
