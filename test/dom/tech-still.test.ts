// What Today and Schedule draw from stands still while a Safety sheet is open over them (apps/tech/src/lib/still.ts), and
// is the newest again as it closes.

import { act } from "react";
import { describe, expect, it } from "vitest";
import { sheetDrawn } from "../../apps/tech/src/lib/sos.ts";
import { useStill } from "../../apps/tech/src/lib/still.ts";
import { renderHook } from "./render-hook.ts";

const draw = (jobs: string) => renderHook((now: string) => useStill(now, "unread"), jobs);

/** A Safety sheet drawn; what it gives closes it. */
function openSheet(): () => void {
  const closes: (() => void)[] = [];
  act(() => {
    closes.push(sheetDrawn());
  });
  return () => {
    act(() => {
      for (const close of closes) close();
    });
  };
}

describe("a page beneath a Safety sheet", () => {
  it("keeps what it drew as the sheet opened, and draws the newest as it closes", () => {
    const page = draw("two jobs");
    page.rerender("three jobs");
    expect(page.current()).toBe("three jobs");
    const close = openSheet();
    page.rerender("one job");
    expect(page.current()).toBe("three jobs");
    page.rerender("no jobs");
    expect(page.current()).toBe("three jobs");
    close();
    expect(page.current()).toBe("no jobs");
    page.unmount();
  });

  it("waits, unread, where it is first drawn with the sheet open", () => {
    const close = openSheet();
    const page = draw("two jobs");
    expect(page.current()).toBe("unread");
    page.rerender("three jobs");
    expect(page.current()).toBe("unread");
    close();
    expect(page.current()).toBe("three jobs");
    page.unmount();
  });

  it("stands still beneath a sheet of its own, and until a Safety sheet over that one has closed too", () => {
    const page = renderHook(({ now, own }: { now: string; own: boolean }) => useStill(now, "unread", own), {
      now: "at the door",
      own: false,
    });
    page.rerender({ now: "closed", own: true });
    expect(page.current()).toBe("at the door");
    const close = openSheet();
    page.rerender({ now: "gone", own: false });
    expect(page.current()).toBe("at the door");
    close();
    expect(page.current()).toBe("gone");
    page.unmount();
  });

  it("stands until the last of two sheets closes", () => {
    const page = draw("two jobs");
    const [first, second] = [openSheet(), openSheet()];
    page.rerender("one job");
    first();
    expect(page.current()).toBe("two jobs");
    second();
    expect(page.current()).toBe("one job");
    page.unmount();
  });
});
