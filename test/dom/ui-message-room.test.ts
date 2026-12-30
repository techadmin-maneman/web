// The room a page has at its end under a message (packages/ui/message-place.ts), on a page that scrolls itself, as the
// client app's do, and one scrolled by what it is in, as the technician app's tabs are. jsdom lays nothing out, so how
// far each scrolls is worked out here: no further than there is page, its room counted, as a browser holds it.

import { afterEach, describe, expect, it, vi } from "vitest";
import { makeRoom, takeRoomBack } from "../../packages/ui/message-place.ts";

/** How far the page scrolls with no room, and the room a message 100 px up gives one whose foot is 73 px up. */
const MOST = 400;
const ROOM = 39;

function drawn(by: string) {
  document.body.innerHTML = '<div id="around"><div id="end" data-page-end></div></div><div id="said"></div>';
  const [around, end, said] = [...document.querySelectorAll<HTMLElement>("div")];
  if (around === undefined || end === undefined || said === undefined) throw new Error("not drawn");
  const scroller = by === "itself" ? end : around;
  if (scroller === end) end.style.overflowY = "auto";
  vi.spyOn(scroller, "getBoundingClientRect").mockReturnValue({ bottom: window.innerHeight - 73 } as DOMRect);
  vi.spyOn(said, "getBoundingClientRect").mockReturnValue({ top: window.innerHeight - 100 } as DOMRect);
  let top = 0;
  const most = () => MOST + (Number.parseFloat(end.style.paddingBottom) || 0);
  Object.defineProperties(scroller, {
    clientHeight: { value: 600 },
    scrollHeight: { get: () => 600 + most() },
    scrollTop: { get: () => (top = Math.min(top, most())) },
  });
  return {
    end,
    scroller,
    says: () => {
      makeRoom(said);
    },
    scrollTo: (to: number) => {
      top = to;
      scroller.dispatchEvent(new Event("scroll"));
    },
  };
}

afterEach(() => {
  document.body.replaceChildren();
  takeRoomBack();
  vi.restoreAllMocks();
});

describe.each(["itself", "what it is in"])("a page scrolled by %s", (by) => {
  it("does not move as a message ends, or another takes its place, and gives the room back once scrolled out", () => {
    const { end, scroller, says, scrollTo } = drawn(by);
    says();
    scrollTo(MOST + ROOM);
    takeRoomBack();
    says();
    expect(scroller.scrollTop).toBe(MOST + ROOM);
    takeRoomBack();
    expect(scroller.scrollTop).toBe(MOST + ROOM);
    scrollTo(MOST + 1);
    expect(end.style.paddingBottom).toBe(`${String(ROOM)}px`);
    scrollTo(MOST);
    expect(end.style.paddingBottom).toBe("");
    expect(scroller.style.scrollPaddingBottom).toBe("");
  });

  it("keeps the next message's room while it is up, wherever the page is scrolled", () => {
    const { end, says, scrollTo } = drawn(by);
    says();
    scrollTo(MOST + ROOM);
    takeRoomBack();
    says();
    scrollTo(0);
    expect(end.style.paddingBottom).toBe(`${String(ROOM)}px`);
    takeRoomBack();
    expect(end.style.paddingBottom).toBe("");
  });

  it("gives it back at once from a page not scrolled into it, or gone", () => {
    const { end, says, scrollTo } = drawn(by);
    says();
    scrollTo(MOST);
    takeRoomBack();
    expect(end.style.paddingBottom).toBe("");
    says();
    scrollTo(MOST + ROOM);
    end.remove();
    takeRoomBack();
    expect(end.style.paddingBottom).toBe("");
  });
});
