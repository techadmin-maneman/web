// A picture's room (packages/ui/Photo.tsx): waiting, here or failed, and never in a recording in any of them. A picture
// that is here stays until its new address is whole. jsdom loads no picture, so each arrives or fails when told.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Photo, type PhotoProps } from "../../packages/ui/Photo.tsx";
import { PhotoFrame } from "../../packages/ui/PhotoFrame.tsx";
import { ILLUSTRATION, states } from "../../packages/ui/words.ts";
import { NOT_RECORDED } from "../../packages/web-kit/usage.ts";

let page: HTMLDivElement;
let root: Root;

const draw = (props: Partial<PhotoProps>) => {
  act(() => {
    root.render(createElement(Photo, { src: "/one", alt: "Front", shape: "3/4", ...props }));
  });
};
const pictures = () => [...page.querySelectorAll("img")];
const addresses = () => pictures().map((each) => each.getAttribute("src"));
const button = () => page.querySelector("button");
/** The last picture drawn, which is the one asked for, loads or does not. */
const answer = async (type: "load" | "error") => {
  await act(async () => {
    pictures().at(-1)?.dispatchEvent(new Event(type));
    await Promise.resolve();
  });
};
const press = () => {
  act(() => button()?.click());
};

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  Object.defineProperty(HTMLImageElement.prototype, "decode", { configurable: true, value: () => Promise.resolve() });
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
});
afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
});

it("frames a page's own picture as it is given, which shows with no script", () => {
  const picture = createElement("picture", null, createElement("img", { src: "/one", alt: "Front" }));
  expect(renderToStaticMarkup(createElement(PhotoFrame, null, picture))).toMatch(
    /^<span class="[^"]*room[^"]*card[^"]*"><picture><img src="\/one" alt="Front"\/><\/picture><\/span>$/,
  );
});

it("keeps one room, unrecorded, while it comes, once it is here and where it did not come", async () => {
  const room = () => page.firstElementChild;
  const shape = () => [...(room()?.classList ?? [])].filter((each) => /tall|card/.test(each)).sort();
  draw({ src: null });
  const waiting = shape();
  expect(waiting).toHaveLength(2);
  expect(page.textContent).toBe("Front");
  draw({});
  expect(shape()).toEqual(waiting);
  await answer("error");
  expect(shape()).toEqual(waiting);
  expect(page.textContent).toBe(`Front. ${states.failed}`);
  for (const props of [{ src: null }, { src: "/two" }, { failed: true }]) {
    draw(props);
    expect(room()?.classList.contains(NOT_RECORDED), JSON.stringify(props)).toBe(true);
  }
});

it("keeps a picture that is here until its new address is whole, and where that one fails", async () => {
  const onFailed = vi.fn();
  draw({ onFailed });
  await answer("load");
  const [shown] = pictures();
  draw({ src: "/two", onFailed });
  expect(addresses()).toEqual(["/one", "/two"]);
  expect(pictures()[0]).toBe(shown);
  expect(pictures().map((each) => each.alt)).toEqual(["Front", ""]);
  await answer("error");
  expect(addresses()).toEqual(["/one"]);
  expect(onFailed).toHaveBeenCalledTimes(1);
  draw({ src: "/three", onFailed });
  const coming = pictures().at(-1);
  await answer("load");
  expect(addresses()).toEqual(["/three"]);
  expect(pictures()[0]).toBe(coming);
});

it("starts again at waiting with a new address where the last had not come, whose late answer changes nothing", async () => {
  let decoded: () => void = () => undefined;
  const slow = new Promise<void>((resolve) => {
    decoded = resolve;
  });
  draw({});
  // Loaded, and still being decoded as the address changes.
  Object.defineProperty(pictures()[0], "decode", { value: () => slow });
  await answer("load");
  draw({ src: "/two" });
  await act(async () => {
    decoded();
    await slow;
  });
  expect(addresses()).toEqual(["/two"]);
  await answer("error");
  expect(page.textContent).toContain(states.failed);
  draw({ src: "/three" });
  expect(page.textContent).toBe("");
  expect(addresses()).toEqual(["/three"]);
});

it("asks for the same address again on a press where it did not come, tells its caller, and does not open", async () => {
  const [onRetry, onOpen] = [vi.fn(), vi.fn()];
  draw({ onRetry, onOpen });
  await answer("error");
  expect(button()?.textContent).toBe(`Front. ${states.failed}`);
  press();
  expect([onRetry.mock.calls.length, onOpen.mock.calls.length]).toEqual([1, 0]);
  expect(addresses()).toEqual(["/one"]);
  expect(page.textContent).toBe("");
  await answer("error");
  expect(page.textContent).toContain(states.failed);
  press();
  await answer("load");
  press();
  expect(onOpen).toHaveBeenCalledTimes(1);
  expect(button()?.getAttribute("aria-label")).toBe("Front");
});

// A link signed twice in one second is the same address.
it("tries an address that did not come once more as it is read again, though it is the same", async () => {
  const read = { url: "/one" };
  draw({ read });
  await answer("error");
  draw({ read });
  expect(page.textContent).toContain(states.failed);
  draw({ read: { url: "/one" } });
  expect(page.textContent).toBe("");
  await answer("load");
  expect(addresses()).toEqual(["/one"]);
});

it("has nothing to press where it did not come and offers no other try", async () => {
  draw({ onOpen: vi.fn() });
  await answer("error");
  expect(button()).toBeNull();
});

it("says its caller's words, unseen in a small room, and draws the AI label from its own name alone", () => {
  draw({ failed: true, failedWords: "Front, not loaded.", small: true });
  expect(page.textContent).toBe("Front, not loaded.");
  draw({ label: "illustration" });
  expect(page.textContent).toBe(ILLUSTRATION);
  draw({ label: "Tue 22 Dec" });
  expect(page.textContent).toBe("Tue 22 Dec");
});
