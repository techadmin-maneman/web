// One AI call's page, and the list it goes back to, drawn for a test (./ops-call.test.ts, ./ops-call-by-chance.test.ts).

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, vi } from "vitest";
import { CallScreen } from "../../apps/ops/src/calls/CallScreen.tsx";
import { CallsScreen } from "../../apps/ops/src/calls/CallsScreen.tsx";
import { PageHead, type RecordHead } from "../../apps/ops/src/frame/PageHead.tsx";
import { dataChanged } from "../../packages/ui/useLoad.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { drawMessages } from "./draw-messages.ts";
import { NOW, plain, settle } from "./ops-call-fixtures.ts";
import { serveCall } from "./ops-call-server.ts";

/** Sets the page up before each test and takes it down after. */
export function callPage() {
  let root: Root;
  const view = {
    page: document.createElement("div"),
    actions: document.createElement("div"),
    head: undefined as RecordHead | undefined,
    /** The page reads itself again, as after a write made anywhere on it; an open drawer is left first. */
    readItself: async () => {
      dataChanged();
      await settle();
    },
    show: async (screen: "call" | "list" = "call") => {
      act(() => {
        root.render(
          createElement(
            PageHead,
            { value: { ...HEAD, actions: view.actions } },
            screen === "call" ? createElement(CallScreen, { callId: "c-1" }) : createElement(CallsScreen),
          ),
        );
      });
      await settle();
    },
    /** Leaves the page, to be shown again from the beginning. */
    leave: () => {
      act(() => {
        root.unmount();
      });
      root = createRoot(view.page);
    },
    score: () => plain(view.page.querySelector("#call-score")?.closest("section")?.textContent),
  };
  const HEAD = {
    ...{ setSub: () => undefined, setOver: () => undefined, setRecord: () => undefined, setHeading: () => undefined },
    setRecordHead: (next: RecordHead | undefined) => {
      view.head = next;
    },
    aside: null,
  };
  beforeEach(() => {
    openDialogsAsJsdomCan();
    vi.spyOn(console, "error");
    vi.useFakeTimers({ now: new Date(NOW), toFake: ["Date", "setTimeout", "clearTimeout"] });
    window.history.replaceState(null, "", "/calls/c-1");
    serveCall();
    view.page = document.body.appendChild(document.createElement("div"));
    view.actions = document.body.appendChild(document.createElement("div"));
    root = createRoot(view.page);
  });
  // After the timers are the test's own, which a message goes by.
  drawMessages();
  afterEach(() => {
    act(() => {
      root.unmount();
    });
    // React tells here of a part that changes another as it is drawn, and, of every test, that it is not told of them.
    const told = vi
      .mocked(console.error)
      .mock.calls.map(([what]) => String(what))
      .filter((what) => !what.includes("not configured to support act"));
    vi.mocked(console.error).mockRestore();
    expect(told).toEqual([]);
    view.page.remove();
    view.actions.remove();
    // A read still to come would never be, once the clock is the real one again, nor any after it.
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  return view;
}
