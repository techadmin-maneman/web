// What holds for every message with Undo (packages/ui/Messages.tsx): its own write does not take it away, and it runs the
// way its app says. What else does is in ui-one-undo.test.ts.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { writeSent } from "../../packages/ui/hold-open.ts";
import { Messages } from "../../packages/ui/Messages.tsx";
import { hearActs } from "../../packages/ui/one-undo.ts";
import { say, saidNow } from "../../packages/ui/say.ts";

let page: HTMLElement;
let root: Root;
const button = () => document.querySelector<HTMLButtonElement>("[data-messages] button");

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
  act(() => {
    root.render(createElement(Messages, { hears: hearActs }));
  });
});
afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
});

describe("Undo", () => {
  it("is offered until another write goes, and not taken away by its own", async () => {
    act(() => {
      say({ words: "Removed", undo: () => Promise.resolve(null) });
    });
    act(() => {
      writeSent()();
    });
    expect(saidNow()).toBeNull();

    let give: (refused: string) => void = () => undefined;
    const answer = new Promise<string>((resolve) => {
      give = resolve;
    });
    act(() => {
      say({
        words: "Saved",
        undo: () => {
          writeSent()();
          return answer;
        },
      });
    });
    act(() => {
      button()?.click();
    });
    expect(saidNow()?.words).toBe("Saved");
    await act(async () => {
      give("Not put back.");
      await answer;
    });
    expect(saidNow()?.words).toBe("Not put back.");
  });

  it("runs the way its app says", async () => {
    const ways: string[] = [];
    act(() => {
      root.render(
        createElement(Messages, {
          hears: hearActs,
          runsUndo: async (undo) => {
            ways.push("before");
            return undo();
          },
        }),
      );
    });
    act(() => {
      say({
        words: "Removed",
        undo: () => {
          ways.push("undo");
          return Promise.resolve(null);
        },
      });
    });
    await act(async () => {
      button()?.click();
      await Promise.resolve();
    });
    expect(ways).toEqual(["before", "undo"]);
  });
});
