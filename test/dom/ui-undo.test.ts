// What holds for every message with Undo (packages/ui/Messages.tsx): its own write does not take it away, and it runs the
// way its app says. What else does is in ui-one-undo.test.ts.

import { act, createElement, Fragment } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { writeSent } from "../../packages/ui/hold-open.ts";
import { Messages } from "../../packages/ui/Messages.tsx";
import { oneUndo } from "../../packages/ui/one-undo.ts";
import { say, saidNow } from "../../packages/ui/say.ts";
import { useLoad } from "../../packages/ui/useLoad.ts";

let page: HTMLElement;
let root: Root;
const button = () => document.querySelector<HTMLButtonElement>("[data-messages] button");

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
  act(() => {
    root.render(createElement(Messages, { undoes: oneUndo((undo) => undo()) }));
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
          undoes: oneUndo(async (undo) => {
            ways.push("before");
            return undo();
          }),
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

  it("is offered again as Try again where it may not have landed, until anything else is begun", async () => {
    let again = 0;
    const undo = () => {
      again += 1;
      return Promise.resolve(null);
    };
    act(() => {
      say({ words: "Request cancelled", undo: () => Promise.resolve({ words: "Not sent.", undo }) });
    });
    const press = () =>
      act(async () => {
        button()?.click();
        await new Promise((settled) => {
          setTimeout(settled, 0);
        });
      });
    await press();
    expect([saidNow()?.words, button()?.textContent]).toEqual(["Not sent.", "Try again"]);
    await press();
    expect([saidNow(), again]).toEqual([null, 1]);

    act(() => {
      say({ words: "Not sent.", tone: "failed", undo });
    });
    act(() => {
      writeSent()();
    });
    expect(saidNow()).toBeNull();
  });

  it("reads the page again and says so in its app's words where that fails, but not for what this browser alone keeps", async () => {
    let reads = 0;
    const lost = () => {
      reads += 1;
      return Promise.resolve(
        reads === 1 ? ({ ok: true, body: "the day" } as const) : ({ ok: false, status: 0, requestId: null } as const),
      );
    };
    function Day() {
      useLoad(lost);
      return null;
    }
    const undoes = oneUndo(
      (undo) => undo(),
      undefined,
      () => "Not read.",
    );
    await act(async () => {
      root.render(createElement(Fragment, null, createElement(Day), createElement(Messages, { undoes })));
      await Promise.resolve();
    });
    const putBack = async (here: boolean) => {
      act(() => {
        say({ words: "Photo removed", here, undo: () => Promise.resolve(null) });
      });
      await act(async () => {
        button()?.click();
        await new Promise((settled) => {
          setTimeout(settled, 0);
        });
      });
      return [reads, saidNow()?.words];
    };
    expect(await putBack(true)).toEqual([1, undefined]);
    expect(await putBack(false)).toEqual([2, "Not read."]);
  });
});
