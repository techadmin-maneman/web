// The sheet a form in the client app opens in (apps/app/src/frame/EditSheet.tsx), by the address it changes, from
// Profile (apps/app/src/profile/AddressSection.tsx) and from a booking's review (apps/app/src/booking/useAddressChange.tsx).

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { say } from "../../packages/ui/say.ts";
import { SAID } from "../../packages/ui/words.ts";
import type { Address } from "../../apps/app/src/api.ts";
import { useAddressChange } from "../../apps/app/src/booking/useAddressChange.tsx";
import { booking, profile } from "../../apps/app/src/content.ts";
import { rememberSignedIn } from "../../apps/app/src/lib/signed-out.ts";
import { AddressSection } from "../../apps/app/src/profile/AddressSection.tsx";
import { holdOf } from "./app-holds.ts";
import { randomOf } from "./app-home-network.ts";
import { somebodyIn } from "./app-somebody-in.ts";
import { historySettled, openDialogsAsJsdomCan } from "./dialogs.ts";

const calls = vi.hoisted(() => ({ saveAddress: vi.fn(), profile: vi.fn(), releaseHold: vi.fn() }));
vi.mock("../../apps/app/src/api.ts", async (original) => {
  const real = await original<typeof import("../../apps/app/src/api.ts")>();
  return { ...real, api: { ...real.api, ...calls } };
});
vi.mock("../../packages/ui/say.ts", () => ({ say: vi.fn() }));

const HOME: Address = {
  ...{ line1: "Palm Grove Society", line2: null, locality: "Sector 65", city: "Gurgaon", pincode: "122018" },
  ...{ access_notes: null, building: null, flat: "House 4417", floor: null, tower: null, landmark: null },
  place_id: null,
};
const LOST = { ok: false, status: 0, code: "offline" } as const;

/** What the API holds, and how it answers: lost before it is kept, or after; or its refusal. */
let stored: Address | null;
let how: "answered" | "lost before" | "lost after" | "refused";
let reads: boolean;
let page: HTMLElement;
let root: Root;

beforeEach(somebodyIn);
beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  openDialogsAsJsdomCan();
  [stored, how, reads] = [HOME, "answered", true];
  calls.saveAddress
    .mockReset()
    .mockImplementation(({ session_token: _, ...sent }: Address & { session_token: string }) => {
      if (how === "refused") return Promise.resolve({ ok: false, status: 422, code: "not_served" });
      if (how !== "lost before") stored = sent;
      return Promise.resolve(how === "answered" ? { ok: true, body: sent } : LOST);
    });
  calls.profile
    .mockReset()
    .mockImplementation(() => Promise.resolve(reads ? { ok: true, body: { address: stored } } : LOST));
  calls.releaseHold.mockReset().mockResolvedValue({ ok: true });
  vi.mocked(say).mockReset();
  page = document.body.appendChild(document.createElement("div"));
  root = createRoot(page);
});
afterEach(async () => {
  act(() => {
    root.unmount();
  });
  page.remove();
  await historySettled();
});

const settle = () => act(() => new Promise((done) => setTimeout(done, 5)));
const buttons = () => [...page.querySelectorAll("button")];
const button = (name: string) => buttons().find((each) => each.textContent === name);
async function press(name: string) {
  const found = button(name);
  if (found === undefined) throw new Error(`no button says ${name}`);
  found.focus();
  act(() => {
    found.click();
  });
  await settle();
}
const flat = () => page.querySelector<HTMLInputElement>("#address-flat");
function types(words: string) {
  act(() => {
    Reflect.set(HTMLInputElement.prototype, "value", words, flat());
    flat()?.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const alert = () => page.querySelector('[data-panel-foot] [role="alert"]')?.textContent ?? null;

let shown: Address | null;
function drawProfile(address: Address | null) {
  shown = address;
  const draw = () => {
    root.render(
      createElement(AddressSection, {
        ...{ address: shown, givenToOps: null, pinned: true },
        onSaved: (next: Address) => {
          shown = next;
          draw();
        },
      }),
    );
  };
  act(draw);
}
const SAVE = profile.form.save;

it("opens on its first box, Cancel at the left of the act, and gives the keyboard back to what opened it", async () => {
  drawProfile(HOME);
  await press(profile.editAddress);
  expect(document.activeElement).toBe(page.querySelector('[role="combobox"]'));
  const foot = [...page.querySelectorAll("[data-panel-foot] button")].map((each) => each.textContent);
  expect(foot).toEqual([profile.form.cancel, SAVE]);
  await press(profile.form.cancel);
  expect([page.querySelector("form"), calls.saveAddress.mock.calls.length]).toEqual([null, 0]);
  expect(document.activeElement).toBe(button(profile.editAddress));
});

it("saved, it closes, the page draws the new address, and Undo puts the old one back", async () => {
  drawProfile(HOME);
  await press(profile.editAddress);
  types("House 12");
  await press(SAVE);
  expect(page.querySelector("form")).toBeNull();
  expect(page.textContent).toContain("House 12");
  const { undo } = vi.mocked(say).mock.calls[0]?.[0] ?? {};
  await act(async () => {
    expect(await undo?.()).toBeNull();
  });
  expect([stored?.flat, page.textContent.includes("House 4417")]).toEqual(["House 4417", true]);
});

it("an Undo does not write over an address given since", async () => {
  drawProfile(HOME);
  await press(profile.editAddress);
  types("House 12");
  await press(SAVE);
  stored = { ...HOME, flat: "House 99" };
  const { undo } = vi.mocked(say).mock.calls[0]?.[0] ?? {};
  expect(await undo?.()).toBe(profile.change.tooLate);
  expect(stored.flat).toBe("House 99");
});

it.each(["before the press", "as what is stored is read", "as it is put back"])(
  "an Undo writes nothing and says nothing where another window has signed somebody else in %s",
  async (when) => {
    drawProfile(HOME);
    await press(profile.editAddress);
    types("House 12");
    await press(SAVE);
    const { undo } = vi.mocked(say).mock.calls[0]?.[0] ?? {};
    const [kept, sends] = [stored, calls.saveAddress.mock.calls.length];
    if (when === "before the press") rememberSignedIn();
    const [readsIt, savesIt] = [calls.profile.getMockImplementation(), calls.saveAddress.getMockImplementation()];
    calls.profile.mockImplementation(async () => {
      const answer: unknown = await readsIt?.();
      if (when === "as what is stored is read") rememberSignedIn();
      return answer;
    });
    calls.saveAddress.mockImplementation(async (address: unknown) => {
      const answer: unknown = await savesIt?.(address);
      rememberSignedIn();
      return answer;
    });
    expect(await undo?.()).toBeNull();
    expect(shown?.flat).toBe("House 12");
    if (when !== "as it is put back") expect([stored, calls.saveAddress.mock.calls.length]).toEqual([kept, sends]);
  },
);

it.each(["answered", "lost after", "refused"] as const)(
  "a save %s once the page has found somebody else in says nothing, and gives them no Undo",
  async (came) => {
    drawProfile(HOME);
    await press(profile.editAddress);
    types("House 12");
    how = came;
    const saves = calls.saveAddress.getMockImplementation();
    let answer: () => void = () => undefined;
    calls.saveAddress.mockImplementation(async (address: unknown) => {
      await new Promise<void>((done) => (answer = done));
      return (await saves?.(address)) as unknown;
    });
    await press(SAVE);
    await somebodyIn();
    answer();
    await settle();
    expect(say).not.toHaveBeenCalled();
    expect([shown?.flat, alert()]).toEqual([HOME.flat, null]);
  },
);

it("offers no Undo where the address before it lacks a part that the API asks for", async () => {
  drawProfile({ ...HOME, flat: null });
  await press(profile.editAddress);
  types("House 12");
  await press(SAVE);
  expect(vi.mocked(say).mock.calls.map(([said]) => said)).toEqual([{ words: SAID.saved, undo: undefined }]);
});

it.each([
  ["refused", true, profile.form.notServed("122018")],
  ["lost before", true, profile.change.failed],
  ["lost after", false, booking.notChecked],
] as const)("%s, read %s: it stays, says why, and keeps what was typed", async (as, isRead, words) => {
  drawProfile(HOME);
  await press(profile.editAddress);
  [how, reads] = [as, isRead];
  types("House 12");
  await press(SAVE);
  expect([alert()?.startsWith(words), flat()?.value]).toEqual([true, "House 12"]);
  expect(say).not.toHaveBeenCalled();
});

it("saved though its answer was lost, it is said to be, once that has been read", async () => {
  drawProfile(HOME);
  await press(profile.editAddress);
  how = "lost after";
  types("House 12");
  await press(SAVE);
  expect([page.querySelector("form"), say]).toEqual([
    null,
    expect.toSatisfy(() => vi.mocked(say).mock.calls.length === 1),
  ]);
});

it("nothing leaves it while its answer is on its way", async () => {
  drawProfile(HOME);
  await press(profile.editAddress);
  let answers: (answer: unknown) => void = () => undefined;
  calls.saveAddress.mockReturnValue(new Promise((done) => (answers = done)));
  types("House 12");
  await press(SAVE);
  await press(profile.form.cancel);
  await press(SAVE);
  const cross = page.querySelector<HTMLButtonElement>("[data-leaves]");
  expect([cross?.disabled, flat()?.value, calls.saveAddress.mock.calls.length]).toEqual([true, "House 12", 1]);
  await act(async () => {
    answers(LOST);
    await Promise.resolve();
  });
});

it("is open for a client with no address; closed, the page says there is none, and a first one has no Undo", async () => {
  stored = null;
  // The page's own title may have the keyboard as the sheet opens with it.
  const title = document.body.appendChild(document.createElement("h1"));
  title.tabIndex = -1;
  title.focus();
  drawProfile(null);
  await press(profile.form.cancel);
  title.remove();
  expect(page.textContent).toContain(profile.noAddress);
  expect(document.activeElement).toBe(page.querySelector("#where"));
  shown = { ...HOME, line1: "" };
  drawProfile(null);
  await press(profile.addAddress);
  for (const [part, words] of Object.entries({
    line1: "Palm Grove",
    flat: "9",
    locality: "Sector 65",
    city: "Gurgaon",
    pincode: "122018",
  })) {
    const box = page.querySelector<HTMLInputElement>(`#address-${part}`);
    act(() => {
      Reflect.set(HTMLInputElement.prototype, "value", words, box);
      box?.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }
  await press(SAVE);
  expect(page.textContent).not.toContain(profile.noAddress);
  expect(vi.mocked(say).mock.calls[0]?.[0].undo).toBeUndefined();
});

/** The review's Change, over a hold whose Pay went unanswered where it `mayLand`. */
async function onReview(mayLand = false) {
  const done: string[] = [];
  calls.releaseHold.mockImplementation(() => {
    done.push("let go");
    return Promise.resolve({ ok: true });
  });
  const Review = () => {
    const { change, over } = useAddressChange(HOME, {
      pays: { mayLand: () => mayLand },
      leaveReview: (_, by, then) => {
        done.push(`asked for ${by}`);
        then();
      },
      dispatch: ({ kind }) => {
        done.push(kind);
      },
      readTimes: () => {
        done.push("times read");
        return Promise.resolve();
      },
    });
    const onClick = () => {
      change(holdOf());
    };
    return createElement("div", null, createElement("button", { onClick }, "Change"), over);
  };
  act(() => {
    root.render(createElement(Review));
  });
  await press("Change");
  return done;
}

it("over the review, left with nothing sent or a save refused, the time held stays", async () => {
  const done = await onReview();
  how = "refused";
  types("House 12");
  await press(booking.address.save);
  await press(profile.form.cancel);
  expect([page.querySelector("form"), done]).toEqual([null, []]);
});

it("over the review, a new address lets the time go before the times are read again", async () => {
  const done = await onReview();
  types("House 12");
  await press(booking.address.save);
  expect(done).toEqual(["asking", "let go", "times read"]);
  expect(say).not.toHaveBeenCalled();
});

it("over the review, a save never answered lets the time go however the sheet is left", async () => {
  const done = await onReview();
  how = "lost before";
  types("House 12");
  await press(booking.address.save);
  expect(done).toEqual([]);
  await press(profile.form.cancel);
  expect(done).toEqual(["asking", "let go", "times read"]);
});

it("over the review, a time that a press may still book is left first", async () => {
  const done = await onReview(true);
  expect([done, page.querySelector("form") !== null]).toEqual([["asked for changeAddress", "times read"], true]);
  await press(profile.form.cancel);
  expect(done).toHaveLength(2);
});

const SEEDS = Array.from({ length: 40 }, (_, seed) => seed + 1);
const HOWS = ["answered", "lost before", "lost after", "refused"] as const;
const pickOf = (seed: number) => {
  const random = randomOf(seed);
  return <T>(from: readonly T[]) => from[Math.floor(random() * from.length)] as T;
};

it.each(SEEDS)(
  "over the review, in any order: no time stays held once a new address may be stored (seed %i)",
  async (seed) => {
    const pick = pickOf(seed);
    const done = await onReview();
    const sent: (typeof how)[] = [];
    for (let step = 0; page.querySelector("form") !== null; step += 1) {
      [how, reads] = [pick(HOWS), pick([true, false])];
      if (step === 6 || !pick([true, true, false])) {
        await press(profile.form.cancel);
      } else {
        types(`House ${String(step)}`);
        sent.push(how);
        await press(booking.address.save);
      }
    }
    const mayStand = sent.some((each) => each !== "refused");
    expect(done, sent.join(", ")).toEqual(mayStand ? ["asking", "let go", "times read"] : []);
  },
);

it.each(SEEDS)(
  "in Profile, in any order: what is said saved is stored and drawn, and Undo writes over nothing newer (seed %i)",
  async (seed) => {
    const pick = pickOf(seed);
    drawProfile(HOME);
    for (let step = 0; step < 6; step += 1) {
      vi.mocked(say).mockClear();
      if (page.querySelector("form") === null) await press(profile.editAddress);
      types(`House ${String(step)}`);
      [how, reads] = [pick(HOWS), pick([true, false])];
      const before = shown;
      await press(SAVE);
      const said = vi.mocked(say).mock.calls[0]?.[0];
      expect(said === undefined, how).toBe(page.querySelector("form") !== null);
      if (said === undefined) continue;
      expect([stored?.flat, page.textContent.includes(`House ${String(step)}`)]).toEqual([
        `House ${String(step)}`,
        true,
      ]);
      const newer = pick([true, false]);
      if (newer) stored = { ...HOME, flat: "Given to ops" };
      [how, reads] = ["answered", pick([true, false])];
      let answer: unknown;
      await act(async () => {
        answer = await said.undo?.();
      });
      if (newer) expect([stored?.flat, answer === null]).toEqual(["Given to ops", false]);
      else if (answer === null) expect([stored?.flat, shown?.flat]).toEqual([before?.flat, before?.flat]);
    }
  },
);

it.each(SEEDS)(
  "in Profile, whenever somebody else signs in: nothing more is sent, said or drawn for the one before (seed %i)",
  async (seed) => {
    const pick = pickOf(seed);
    const when = pick(["never", "as it is saved", "once it is", "as Undo reads", "as Undo writes"] as const);
    let isUndo = false as boolean;
    let isOther = false as boolean;
    let sentLate = 0;
    const signsIn = async (now: typeof when) => {
      if (when !== now || isOther) return;
      isOther = true;
      await somebodyIn();
    };
    const [saves, read] = [calls.saveAddress.getMockImplementation(), calls.profile.getMockImplementation()];
    calls.saveAddress.mockImplementation(async (address: unknown) => {
      if (isOther) sentLate += 1;
      const answer: unknown = await saves?.(address);
      await signsIn(isUndo ? "as Undo writes" : "as it is saved");
      return answer;
    });
    calls.profile.mockImplementation(async () => {
      const answer: unknown = await read?.();
      if (isUndo) await signsIn("as Undo reads");
      return answer;
    });
    drawProfile(HOME);
    await press(profile.editAddress);
    types("House 12");
    [how, reads] = [pick(HOWS), pick([true, false])];
    await press(SAVE);
    const said = vi.mocked(say).mock.calls[0]?.[0];
    if (isOther) expect([said, shown?.flat]).toEqual([undefined, HOME.flat]);
    if (said === undefined) return;
    isUndo = true;
    [how, reads] = [pick(HOWS), pick([true, true, false])];
    await signsIn("once it is");
    let answer: unknown;
    await act(async () => {
      answer = await said.undo?.();
    });
    if (isOther) expect([answer, shown?.flat, sentLate]).toEqual([null, "House 12", 0]);
  },
);
