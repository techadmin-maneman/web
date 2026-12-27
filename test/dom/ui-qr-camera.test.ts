// The camera's reads (packages/ui/QrCamera.tsx; docs/decisions/0271-the-technician-follow-ups.md): each frame read for a
// QR code until one is taken, which `onRead` is given once; a code `takes` refuses leaves it reading. The camera's stream
// and the decoder's worker are stand-ins: the decoder answers what the test lines up, a frame at a time.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const lined: (string | null)[] = [];
let framesRead = 0;

/** What the camera is doing, one of the same three things until a test changes it, and how often it was asked again. */
const OPEN = { state: "open", stream: {} };
const REFUSED = { state: "refused" };
const OPENING = { state: "opening" };
let camera: { state: string } = OPEN;
const reopen = vi.fn();

vi.mock("../../packages/ui/useCamera.ts", () => ({ useCamera: () => [camera, reopen] }));
vi.mock("../../packages/ui/qr-decoder.ts", () => ({
  qrDecoder: () => ({
    read: () => {
      framesRead += 1;
      return Promise.resolve(lined.shift() ?? null);
    },
    close: () => undefined,
  }),
}));

const { QrCamera } = await import("../../packages/ui/QrCamera.tsx");
const { ScanField } = await import("../../packages/ui/ScanField.tsx");

const WORDS = { opening: "Opening the camera…", refused: "No camera.", retry: "Try again" };

let page: HTMLDivElement;
let root: Root;

const broughtIntoView = vi.fn();

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  // jsdom lays nothing out, so has nothing to scroll.
  Element.prototype.scrollIntoView = broughtIntoView;
  broughtIntoView.mockClear();
  vi.useFakeTimers();
  lined.length = 0;
  framesRead = 0;
  camera = OPEN;
  reopen.mockClear();
  // A picture a frame's worth wide, playing, and a canvas that hands back a frame.
  Object.defineProperty(HTMLMediaElement.prototype, "play", { configurable: true, value: () => Promise.resolve() });
  Object.defineProperty(HTMLVideoElement.prototype, "videoWidth", { configurable: true, get: () => 640 });
  Object.defineProperty(HTMLVideoElement.prototype, "videoHeight", { configurable: true, get: () => 480 });
  Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
    configurable: true,
    value: () => ({ drawImage: () => undefined, getImageData: () => ({}) }),
  });
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  vi.useRealTimers();
});

/** Lets the camera read `frames` frames, each after its wait. */
async function readFrames(frames: number): Promise<void> {
  for (let frame = 0; frame < frames; frame += 1) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
  }
}

describe("the camera", () => {
  it("reads past a code it does not take, and gives the next it takes once, reading no more after", async () => {
    lined.push("MM-ESS-0000001-A", "MM-ESS-0000001-A", "MM-ESS-0000002-B", "MM-ESS-0000003-C");
    const read: string[] = [];
    act(() => {
      root.render(
        createElement(QrCamera, {
          words: WORDS,
          takes: (text: string) => text !== "MM-ESS-0000001-A",
          onRead: (text: string) => {
            read.push(text);
          },
        }),
      );
    });
    await readFrames(6);
    expect(read).toEqual(["MM-ESS-0000002-B"]);
    expect(framesRead).toBe(3);
  });

  it("takes the first code it reads where no screen says what it takes", async () => {
    lined.push(null, "MM-ESS-0000001-A", "MM-ESS-0000002-B");
    const read: string[] = [];
    act(() => {
      root.render(
        createElement(QrCamera, {
          words: WORDS,
          onRead: (text: string) => {
            read.push(text);
          },
        }),
      );
    });
    await readFrames(5);
    expect(read).toEqual(["MM-ESS-0000001-A"]);
  });

  const draw = (onRead: (text: string) => void) => {
    act(() => {
      root.render(createElement(QrCamera, { words: WORDS, onRead }));
    });
  };

  it("names the code under its tick, buzzes once, and hands it over after a moment", async () => {
    const vibrate = vi.fn(() => true);
    Reflect.set(navigator, "vibrate", vibrate);
    const read: string[] = [];
    lined.push(" mm-ess-0000001-a ");
    draw((text) => read.push(text));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(page.querySelector('[role="status"]')?.textContent).toBe("MM-ESS-0000001-A");
    // Within the picture: a line beneath it would move what follows, for a moment.
    expect(page.querySelector("video")?.parentElement?.querySelector('[role="status"]')).not.toBeNull();
    expect(page.querySelector('[class*="read"] svg')).not.toBeNull();
    expect(vibrate).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });
    expect(read).toEqual([]);
    await readFrames(3);
    expect(read).toEqual([" mm-ess-0000001-a "]);
    expect(vibrate).toHaveBeenCalledTimes(1);
    Reflect.deleteProperty(navigator, "vibrate");
  });

  it("gives nothing where what closed it in that moment was not its own Stop", async () => {
    const heard: string[] = [];
    lined.push("P-0412");
    act(() => {
      root.render(createElement(QrCamera, { words: WORDS, onRead: (text: string) => heard.push(text) }));
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(page.textContent).toContain("P-0412");
    act(() => {
      root.render(null);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(heard).toEqual([]);
  });

  it("hands over a code already shown as read when Stop closes it in that moment, once", async () => {
    const heard: string[] = [];
    lined.push("P-0412");
    act(() => {
      root.render(
        createElement(ScanField, {
          words: { ...WORDS, label: "Label", add: "Add", camera: "Camera", stop: "Stop camera" },
          onScan: (label: string) => heard.push(label),
        }),
      );
    });
    const press = (name: string) => {
      act(() => {
        [...page.querySelectorAll("button")].find((each) => each.textContent === name)?.click();
      });
    };
    press("Camera");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(heard).toEqual([]);
    press("Stop camera");
    expect(heard).toEqual(["P-0412"]);
    await readFrames(6);
    expect(heard).toEqual(["P-0412"]);
    expect(page.querySelector("video")).toBeNull();
  });

  it("says a refused camera is refused, and asks again from its button, busy until it answers", () => {
    camera = REFUSED;
    draw(() => undefined);
    const retry = () => page.querySelector("button");
    expect(page.querySelector('[role="alert"]')?.textContent).toBe(WORDS.refused);
    expect(retry()?.textContent).toBe(WORDS.retry);
    camera = OPENING;
    act(() => {
      retry()?.click();
    });
    expect(reopen).toHaveBeenCalledTimes(1);
    expect(retry()?.getAttribute("aria-busy")).toBe("true");
    expect(page.querySelector('[role="alert"]')).toBeNull();
    camera = OPEN;
    draw(() => undefined);
    expect(retry()).toBeNull();
    // Opened afresh later, as a phone's page is when it comes back, it is no second try.
    camera = OPENING;
    draw(() => undefined);
    expect(retry()).toBeNull();
    expect(page.textContent).toContain(WORDS.opening);
  });
});
