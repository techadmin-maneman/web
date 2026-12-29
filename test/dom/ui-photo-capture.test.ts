// The one camera (packages/ui/PhotoCapture.tsx): one press makes one photograph, one still being made as the camera is
// closed is dropped, one that cannot be made starts the view again and is still reported, and a refusal is the caller's
// other way or its words. The camera's stream is a stand-in, and the canvas hands its photograph over when told.

import { act, createElement, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openDialogsAsJsdomCan } from "./dialogs.ts";

const OPEN = { state: "open", stream: {} };
const REFUSED = { state: "refused" };
let camera: { state: string } = OPEN;
const reopen = vi.fn();
vi.mock("../../packages/ui/useCamera.ts", () => ({ useCamera: () => [camera, reopen] }));

const { PhotoCapture } = await import("../../packages/ui/PhotoCapture.tsx");
type Props = ComponentProps<typeof PhotoCapture>;

const TAKES = [
  { key: "top", label: "Top", prompt: "Above the crown", guide: "head" as const },
  { key: "front", label: "Front", prompt: "Face the camera" },
  { key: "left", label: "Left", prompt: "Turn right" },
];
const WORDS = { title: "Your photo", view: "The view", shutter: "Take", close: "Close", again: "Retake" };

let page: HTMLDivElement;
let root: Root;
/** The photographs being made, each waiting for what the canvas gives. */
let making: ((photo: Blob | null) => void)[];
const play = vi.fn(() => Promise.resolve());
const pause = vi.fn();
openDialogsAsJsdomCan();
const heard = { onTaken: vi.fn(), onRefused: vi.fn(), onAgain: vi.fn(), onClose: vi.fn() };

const define = (on: object, name: string, value: unknown) => {
  Object.defineProperty(on, name, { configurable: true, writable: true, value });
};

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  camera = OPEN;
  making = [];
  for (const each of [play, pause, reopen, ...Object.values(heard)]) each.mockClear();
  define(HTMLMediaElement.prototype, "play", play);
  define(HTMLMediaElement.prototype, "pause", pause);
  define(HTMLVideoElement.prototype, "videoWidth", 640);
  define(HTMLVideoElement.prototype, "videoHeight", 480);
  define(HTMLVideoElement.prototype, "clientWidth", 320);
  define(HTMLVideoElement.prototype, "clientHeight", 480);
  define(HTMLCanvasElement.prototype, "getContext", () => ({
    translate: () => undefined,
    scale: () => undefined,
    drawImage: () => undefined,
  }));
  define(HTMLCanvasElement.prototype, "toBlob", (done: (photo: Blob | null) => void) => making.push(done));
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

function draw(some: Partial<Props> = {}): void {
  act(() => {
    root.render(createElement(PhotoCapture, { takes: TAKES.slice(0, 1), words: WORDS, ...heard, ...some }));
  });
}

const button = (name: string) =>
  [...page.querySelectorAll("button")].find((each) => (each.getAttribute("aria-label") ?? each.textContent) === name);

const press = (name: string) => {
  act(() => {
    button(name)?.click();
  });
};

const firstFrame = () => {
  act(() => {
    page.querySelector("video")?.dispatchEvent(new Event("loadeddata"));
  });
};

const made = (photo: Blob | null) =>
  act(async () => {
    making.shift()?.(photo);
    await Promise.resolve();
  });

describe("the camera", () => {
  it("waits for its first frame, saying so, then makes one photograph of a press, however often it is pressed", async () => {
    draw();
    expect(button("Take")?.disabled).toBe(true);
    expect(page.querySelector('[role="status"]')?.textContent).toBe("Loading…");
    firstFrame();
    expect(page.querySelector('[role="status"]')?.textContent).toBe("");

    press("Take");
    press("Take");
    expect(pause).toHaveBeenCalledTimes(1);
    expect(making).toHaveLength(1);
    const photo = new Blob(["photo"]);
    await made(photo);
    expect(heard.onTaken.mock.calls).toEqual([[photo, "top"]]);
  });

  it("drops a photograph still being made as it is closed", async () => {
    draw();
    firstFrame();
    press("Take");
    act(() => {
      root.render(null);
    });
    await made(new Blob(["photo"]));
    expect(heard.onTaken).not.toHaveBeenCalled();
  });

  it("runs the view again where the photograph cannot be made, and lets the failure be reported", async () => {
    const reported = vi.fn();
    process.on("unhandledRejection", reported);
    draw();
    firstFrame();
    press("Take");
    await made(null);
    await vi.waitFor(() => {
      expect(reported).toHaveBeenCalledTimes(1);
    });
    process.off("unhandledRejection", reported);
    expect(play).toHaveBeenCalledTimes(1);
    expect(heard.onTaken).not.toHaveBeenCalled();
    expect(button("Take")?.disabled).toBe(false);
  });

  it("tells a refusal to a caller with another way, once a photograph being made has landed", async () => {
    draw();
    firstFrame();
    press("Take");
    camera = REFUSED;
    draw();
    expect(heard.onRefused).not.toHaveBeenCalled();
    await made(new Blob(["photo"]));
    expect(heard.onTaken).toHaveBeenCalledTimes(1);
    expect(heard.onRefused).toHaveBeenCalledTimes(1);
  });

  it("says the caller's words where it is refused, and asks again", () => {
    camera = REFUSED;
    draw({ refused: { line: "The camera is blocked.", retry: "Try again" } });
    expect(page.querySelector('[role="alert"]')?.textContent).toContain("The camera is blocked.");
    press("Try again");
    expect(reopen).toHaveBeenCalledTimes(1);
  });

  it("keeps one dialog from the camera to the photograph and back, and gives it the keyboard", () => {
    draw();
    const dialog = page.querySelector("dialog");
    const looking = { src: "blob:one", alt: "Your photo", check: "Clear?", use: "Use photo", onUse: vi.fn() };
    draw({ looking });
    expect(page.querySelector("dialog")).toBe(dialog);
    expect(document.activeElement).toBe(dialog);
    expect(page.querySelector("video")).toBeNull();
    press("Retake");
    expect(heard.onAgain).toHaveBeenCalledWith(null);
  });
});

describe("the camera with several to take", () => {
  it("draws no tiles for one, and for several says which is now and takes a taken one again", () => {
    draw();
    expect(page.querySelector("li")).toBeNull();
    // The middle one was taken again: the first not taken is the one now, and the last taken is what Retake drops.
    draw({ takes: TAKES, taken: { top: "blob:top", left: null } });
    expect(page.querySelector('[aria-current="step"]')?.textContent).toBe("Front");
    expect(page.textContent).toContain("Face the camera");
    press("Retake, Top");
    press("Retake");
    expect(heard.onAgain.mock.calls).toEqual([["top"], ["left"]]);
  });

  it("lands a photograph under the name it was pressed for, though an earlier one is taken again meanwhile", async () => {
    draw({ takes: TAKES, taken: { top: "blob:top" } });
    firstFrame();
    press("Take");
    draw({ takes: TAKES, taken: {} });
    const photo = new Blob(["photo"]);
    await made(photo);
    expect(heard.onTaken.mock.calls).toEqual([[photo, "front"]]);
  });

  it("gives the shutter's place to the caller's button once all are taken", () => {
    const onDone = vi.fn();
    draw({ takes: TAKES, taken: { top: null, front: null, left: null }, done: { label: "Done", onDone } });
    expect(button("Take")).toBeUndefined();
    press("Done");
    expect(onDone).toHaveBeenCalledTimes(1);
  });
});
