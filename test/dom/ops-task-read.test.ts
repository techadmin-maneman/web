// What Today opens on (apps/ops/src/lib/waiting.ts's useTaskRead): a read of its own, in the city chosen. An earlier one
// that did not come, left by a page since closed, was drawn as Today's own for a frame.

import { act } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useCity } from "../../apps/ops/src/lib/city.ts";
import { useTaskRead } from "../../apps/ops/src/lib/waiting.ts";
import { contractChecked } from "./contract-fetch.ts";
import { answered, renderHook } from "./render-hook.ts";

const WHO = {
  signed_in_as: "ops@localhost",
  sign_out: null,
  staff: { enforced: false, listed: false, roles: [], may_call: [] },
  cities: ["Gurgaon", "Delhi"],
  every_city: true,
};

const unavailable = () => Response.json({ error: { code: "unavailable", request_id: "test" } }, { status: 503 });

/** Every state drawn since the page opened, in order. */
let drawn: string[];
/** The reads of the board not yet answered. */
let waiting: (() => void)[];

/** Today, opened: what it draws each time, and the way to choose another city. */
const openToday = () =>
  renderHook(() => {
    const { choose } = useCity();
    const [{ state }, again] = useTaskRead();
    drawn.push(state);
    return { choose, again };
  });

/** The board's reads come back refused. */
async function refuse(): Promise<void> {
  for (const answer of waiting.splice(0)) answer();
  await answered();
}

beforeEach(() => {
  drawn = [];
  waiting = [];
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", (url) => {
      if (new URL(url, location.href).pathname === "/api/whoami") return Response.json(WHO);
      return new Promise<Response>((resolve) => {
        waiting.push(() => {
          resolve(unavailable());
        });
      });
    }),
  );
});

describe("what Today opens on", () => {
  it("draws its own read on its way, never the failure an earlier page left", async () => {
    const first = openToday();
    await answered();
    await refuse();
    expect(drawn.at(-1)).toBe("failed");
    first.unmount();

    drawn = [];
    const second = openToday();
    await answered();
    expect(new Set(drawn)).toEqual(new Set(["loading"]));
    await refuse();
    expect(drawn.at(-1)).toBe("failed");
    second.unmount();
  });

  it("draws another city's read on its way, then its own failure", async () => {
    const today = openToday();
    await answered();
    await refuse();
    expect(drawn.at(-1)).toBe("failed");

    drawn = [];
    act(() => {
      today.current().choose("Delhi");
    });
    await answered();
    expect(new Set(drawn)).toEqual(new Set(["loading"]));
    await refuse();
    expect(drawn.at(-1)).toBe("failed");

    drawn = [];
    act(() => {
      today.current().again();
    });
    expect(drawn.at(-1)).toBe("loading");
    today.unmount();
  });
});
