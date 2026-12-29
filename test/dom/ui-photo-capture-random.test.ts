// The camera (packages/ui/PhotoCapture.tsx) used by chance, the same for each seed: photographs made or failed late, the
// stream lost, back or refused, one taken again, the camera closed and opened. Each photograph lands once, under the
// name it was pressed for, or not at all; the shutter is ready exactly while there is a view and something to take.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { openDialogsAsJsdomCan } from "./dialogs.ts";

type State = "opening" | "open" | "refused";
let camera: { state: State; stream?: object } = { state: "opening" };
vi.mock("../../packages/ui/useCamera.ts", () => ({ useCamera: () => [camera, () => undefined] }));
const { PhotoCapture } = await import("../../packages/ui/PhotoCapture.tsx");

const KEYS = ["top", "front", "left"];
const TAKES = KEYS.map((key) => ({ key, label: key, prompt: `The ${key}` }));
const WORDS = { title: "Your photo", view: "The view", shutter: "Take", close: "Close", again: "Retake" };

let host: HTMLElement;
let root: Root;
/** The photographs being made, the first pressed first, each waiting for what the canvas gives. */
let canvases: ((photo: Blob | null) => void)[];
openDialogsAsJsdomCan();

const define = (on: object, name: string, value: unknown) => {
  Object.defineProperty(on, name, { configurable: true, writable: true, value });
};
const unreported = () => undefined;

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  canvases = [];
  define(HTMLMediaElement.prototype, "play", () => Promise.resolve());
  define(HTMLMediaElement.prototype, "pause", () => undefined);
  for (const side of ["videoWidth", "videoHeight", "clientWidth", "clientHeight"]) {
    define(HTMLVideoElement.prototype, side, 480);
  }
  const drawing = { translate: unreported, scale: unreported, drawImage: unreported };
  define(HTMLCanvasElement.prototype, "getContext", () => drawing);
  define(HTMLCanvasElement.prototype, "toBlob", (done: (photo: Blob | null) => void) => canvases.push(done));
  // One that cannot be made is left to our error reports.
  process.on("unhandledRejection", unreported);
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => {
    root.unmount();
  });
  host.remove();
  process.off("unhandledRejection", unreported);
});

const button = (name: string) =>
  [...host.querySelectorAll("button")].find((each) => (each.getAttribute("aria-label") ?? each.textContent) === name);

it.each(Array.from({ length: 80 }, (_, nth) => nth + 1))(
  "lands each photograph where it was pressed: seed %i",
  async (seed) => {
    let at = seed;
    /** A number below `most`, the same for the same seed. */
    const pick = (most: number): number => {
      at = (at * 48_271) % 2_147_483_647;
      return at % most;
    };
    const did: string[] = [];
    let taken: Readonly<Record<string, string>> = {};
    let ready = false;
    /** What is being made, by the name it was pressed for; null for one whose camera was closed. */
    let making: (string | null)[] = [];
    const landed: string[] = [];
    const due: string[] = [];
    let told = 0;
    let toTell = 0;
    /** Refused while a photograph is being made: told once it has landed or failed, if it is refused still. */
    const refusal = { owed: false };
    camera = { state: "opening" };

    const draw = () => {
      act(() => {
        root.render(
          createElement(PhotoCapture, {
            ...{ takes: TAKES, taken, words: WORDS, onClose: unreported },
            onTaken: (_photo: Blob, key: string) => {
              landed.push(key);
              taken = { ...taken, [key]: "blob:photo" };
            },
            onRefused: () => {
              told += 1;
            },
            onAgain: (key: string | null) => {
              taken = Object.fromEntries(Object.entries(taken).filter(([each]) => each !== key));
            },
          }),
        );
      });
    };
    const live = () => making.some((key) => key !== null);
    const turn = (state: State) => {
      camera = state === "open" ? { state, stream: {} } : { state };
      ready = false;
      refusal.owed = state === "refused" && live();
      if (state === "refused" && !live()) toTell += 1;
      draw();
    };
    draw();

    for (let step = 0; step < 40; step += 1) {
      const now = KEYS.find((key) => !(key in taken));
      const doing = pick(9);
      if (doing <= 1 && camera.state === "open") {
        did.push("a frame");
        ready = true;
        act(() => {
          host.querySelector("video")?.dispatchEvent(new Event("loadeddata"));
        });
      } else if (doing <= 3) {
        did.push(`pressed for ${now ?? "nothing"}`);
        if (ready && now !== undefined && !live()) making = [...making, now];
        act(() => {
          button("Take")?.click();
          button("Take")?.click();
        });
      } else if (doing <= 5 && making.length > 0) {
        const [key = null, ...rest] = making;
        const fails = pick(4) === 0;
        did.push(`${key ?? "one of a closed camera"} ${fails ? "failed" : "made"}`);
        making = rest;
        if (key !== null && !fails) due.push(key);
        if (key !== null && refusal.owed) toTell += 1;
        if (key !== null) refusal.owed = false;
        await act(async () => {
          canvases.shift()?.(fails ? null : new Blob(["photo"]));
          await Promise.resolve();
        });
      } else if (doing === 6) {
        const state = (["opening", "open", "refused"] as const)[pick(3)] ?? "open";
        did.push(`the camera ${state}`);
        // Asked for again first, whatever came before (packages/ui/useCamera.ts).
        turn("opening");
        if (state !== "opening") turn(state);
      } else if (doing === 7) {
        const again = Object.keys(taken)[pick(3)];
        if (again === undefined) continue;
        did.push(`${again} again`);
        act(() => {
          button(`Retake, ${again}`)?.click();
        });
      } else if (doing === 8 && pick(3) === 0) {
        did.push("closed, and opened");
        making = making.map(() => null);
        act(() => {
          root.render(null);
        });
        turn(camera.state);
      }
      draw();

      const said = did.join("; ");
      expect(landed, said).toEqual(due);
      expect(told, said).toBe(toTell);
      const shutter = button("Take");
      expect(shutter?.disabled, said).toBe(!ready || KEYS.every((key) => key in taken));
      expect(shutter?.getAttribute("aria-busy") === "true", said).toBe(live());
    }
  },
);
