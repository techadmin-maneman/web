// A list read a page at a time (apps/ops/src/lib/older-pages.ts), as the chats, Activity and the discount codes' uses
// are: read again as deep as it is shown, so nothing on it is drawn from a page read before. Every name is made up.

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dataChanged, forgetKept, valueOfLoad, type Answered } from "@maneman/ui/useLoad";
import { useChats } from "../../apps/ops/src/care/chats.ts";
import { settings } from "../../apps/ops/src/content/settings.ts";
import { EveryUse } from "../../apps/ops/src/discount-codes/EveryUse.tsx";
import { useLog } from "../../apps/ops/src/lib/older-pages.ts";
import { contractChecked } from "./contract-fetch.ts";
import { ARJUN } from "./ops-messages-fixtures.ts";
import { answered, renderHook, type Rendered } from "./render-hook.ts";

interface Page {
  readonly rows: readonly { readonly id: string }[];
  readonly next_cursor: string | null;
}

const PER_PAGE = 2;
const NO_ANSWER: Answered<Page> = { ok: false, status: 0, requestId: null };

/** The rows as they stand, a letter each, the latest first. */
let standing: string;
/** Every page asked for, by where it starts. */
let asked: number[];
/** What a page is answered with instead, by where it starts. */
let instead: Map<number, Promise<Answered<Page>>>;
let open: Rendered<unknown>[];

function read(cursor?: string): Promise<Answered<Page>> {
  const from = Number(cursor ?? 0);
  asked.push(from);
  const rows = Array.from(standing.slice(from, from + PER_PAGE), (id) => ({ id }));
  const next_cursor = from + PER_PAGE < standing.length ? String(from + PER_PAGE) : null;
  return instead.get(from) ?? Promise.resolve({ ok: true, body: { rows, next_cursor } });
}
const rowsOf = (page: Page) => page.rows;

async function opened() {
  const hook = renderHook(() => useLog(read, rowsOf));
  open.push(hook);
  await answered();
  const press = async () => {
    act(() => void hook.current().showOlder());
    await answered();
  };
  /** Read again as a write taken elsewhere in the app has it read. */
  const readAgain = async () => {
    asked = [];
    act(dataChanged);
    await act(() => new Promise((resolve) => setTimeout(resolve, 260)));
  };
  const shown = () =>
    valueOfLoad(hook.current().loaded)
      ?.rows.map((row) => row.id)
      .join("");
  return { hook, press, readAgain, shown };
}

beforeEach(() => {
  forgetKept();
  standing = "abcde";
  asked = [];
  instead = new Map();
  open = [];
});

afterEach(() => {
  for (const hook of open) hook.unmount();
  vi.unstubAllGlobals();
});

describe("a log with its older rows open beneath", () => {
  it("is read again as deep as it is shown, each row once, as it now stands", async () => {
    const { hook, press, readAgain, shown } = await opened();
    expect(shown()).toBe("ab");
    await press();
    expect(shown()).toBe("abcd");

    // A row new at the top moves one off the latest page; another is gone from the page beneath.
    standing = "nabde";
    await readAgain();
    expect([asked, shown()]).toEqual([[0, 2], "nabd"]);
    // One pushed off the latest page is then gone as well, and the list is no longer than a page.
    standing = "na";
    await readAgain();
    expect([shown(), valueOfLoad(hook.current().loaded)?.next]).toEqual(["na", null]);
  });

  it("draws a row that moves up while its pages are read once, where it is now", async () => {
    const { press, readAgain, shown } = await opened();
    instead.set(2, Promise.resolve({ ok: true, body: { rows: [{ id: "b" }, { id: "c" }], next_cursor: null } }));
    await press();
    expect(shown()).toBe("abc");
    await readAgain();
    expect(shown()).toBe("abc");
  });

  it("asks at once for the pages after the latest while it ends where it did", async () => {
    const { press, readAgain, shown } = await opened();
    await press();
    await press();
    expect(shown()).toBe("abcde");
    // Held until the one after it is asked for too: asked for in turn, that would never come.
    const second = Promise.withResolvers<Answered<Page>>();
    instead.set(2, second.promise);
    const again = readAgain();
    await vi.waitFor(() => {
      expect(asked).toEqual([0, 2, 4]);
    });
    second.resolve({ ok: true, body: { rows: [{ id: "c" }, { id: "d" }], next_cursor: "4" } });
    await again;
    await answered();
    expect([asked, shown()]).toEqual([[0, 2, 4], "abcde"]);
  });

  it("asks for each in turn, and for none twice, once the latest ends elsewhere", async () => {
    const { press, readAgain, shown } = await opened();
    await press();
    await press();
    standing = "nabcde";
    const rows = ["n", "a", "b"].map((id) => ({ id }));
    instead.set(0, Promise.resolve({ ok: true, body: { rows, next_cursor: "3" } }));
    await readAgain();
    expect([asked, shown()]).toEqual([[0, 3, 5], "nabcde"]);
  });

  it("draws the rows pressed for where a write lands before they come", async () => {
    const { hook, shown } = await opened();
    const older = Promise.withResolvers<undefined>();
    instead.set(
      2,
      older.promise.then(() => ({ ok: true, body: { rows: [{ id: "c" }], next_cursor: null } })),
    );
    act(() => void hook.current().showOlder());
    await answered();
    act(dataChanged);
    await act(async () => {
      older.resolve(undefined);
      await new Promise((resolve) => setTimeout(resolve, 260));
    });
    await answered();
    expect([shown(), hook.current().olderFailed]).toEqual(["abc", null]);
  });

  it("keeps the list where a press that fails comes while a write has it read again", async () => {
    const { hook, shown } = await opened();
    const latest = Promise.withResolvers<Answered<Page>>();
    instead.set(0, latest.promise);
    instead.set(2, Promise.resolve(NO_ANSWER));
    act(dataChanged);
    await act(() => new Promise((resolve) => setTimeout(resolve, 260)));
    act(() => void hook.current().showOlder());
    latest.resolve({ ok: true, body: { rows: [{ id: "a" }, { id: "b" }], next_cursor: "2" } });
    await answered();
    expect([shown(), hook.current().olderFailed]).toEqual(["ab", { requestId: null, refused: false }]);
  });

  it("draws nothing once a press is refused: the list is not theirs to read any more", async () => {
    const { hook, press, shown } = await opened();
    const refused: Answered<Page> = { ok: false, status: 403, requestId: "r-1" };
    instead.set(0, Promise.resolve(refused));
    instead.set(2, Promise.resolve(refused));
    await press();
    await answered();
    expect([shown(), hook.current().loaded]).toEqual([
      undefined,
      { state: "failed", notFound: false, requestId: "r-1" },
    ]);
  });

  it("keeps the list through a press stopped before the API, whose answer has none of its IDs", async () => {
    const { hook, press, shown } = await opened();
    instead.set(2, Promise.resolve({ ok: false, status: 403, requestId: null }));
    await press();
    expect([shown(), hook.current().olderFailed]).toEqual(["ab", { requestId: null, refused: false }]);
  });

  it("says a press was not answered, keeps what is shown, and asks no deeper until pressed again", async () => {
    const { hook, press, readAgain, shown } = await opened();
    instead.set(2, Promise.resolve(NO_ANSWER));
    await press();
    expect([shown(), hook.current().olderFailed]).toEqual(["ab", { requestId: null, refused: false }]);
    await readAgain();
    expect(asked).toEqual([0]);
    instead.clear();
    await press();
    expect([shown(), hook.current().olderFailed]).toEqual(["abcd", null]);
  });
});

describe("the chats on Messages", () => {
  /** Each page asked for once `holding`, to be answered or not by hand. */
  let held: ((answers: boolean) => void)[];
  let holding: boolean;

  const chatsPage = (from: number) => {
    const names = Array.from(standing.slice(from, from + PER_PAGE));
    return Response.json({
      conversations: names.map((name) => ({
        ...ARJUN,
        id: `c1000000-0000-4000-8000-0000000000${name.charCodeAt(0).toString(16)}`,
        person: { id: ARJUN.person?.id, name },
      })),
      next_cursor: from + PER_PAGE < standing.length ? String(from + PER_PAGE) : null,
      counts: { open: 0, mine: 0, waiting: 0 },
    });
  };

  /** Both pages of a read answered: each reply takes a few turns, its contract checked. */
  const settled = async () => {
    for (let turn = 0; turn < 6; turn += 1) await answered();
  };

  const chatsOpened = async () => {
    const hook = renderHook(() => useChats("open", "", false));
    open.push(hook);
    await settled();
    const shown = () =>
      valueOfLoad(hook.current().loaded)
        ?.rows.map((chat) => chat.person?.name)
        .join("");
    return { hook, shown };
  };

  beforeEach(() => {
    [held, holding] = [[], false];
    vi.stubGlobal(
      "fetch",
      contractChecked("ops", async (url) => {
        const from = new URL(url, "https://ops.maneman.test").searchParams.get("cursor");
        const answers = holding ? await new Promise<boolean>((letGo) => held.push(letGo)) : true;
        if (!answers) return Response.json({ error: { code: "unavailable", request_id: "r-1" } }, { status: 503 });
        return chatsPage(Number(from ?? 0));
      }),
    );
  });

  it("stay as they were where a press fails, and the read on the timer beside it, until pressed again", async () => {
    const { hook, shown } = await chatsOpened();
    holding = true;
    act(() => void hook.current().showOlder());
    await settled();
    act(hook.current().refresh);
    await settled();
    // The two ask for the same two pages, so the console sends each once.
    expect(held).toHaveLength(1);
    held.shift()?.(true);
    await settled();
    expect(held).toHaveLength(1);
    held.shift()?.(false);
    await settled();
    expect([shown(), hook.current().loadingOlder]).toEqual(["ab", false]);
    holding = false;
    act(hook.current().refresh);
    await settled();
    expect(shown()).toBe("ab");
    act(() => void hook.current().showOlder());
    await settled();
    expect(shown()).toBe("abcd");
  });

  it("are as deep as they were left once Messages is opened again", async () => {
    const { hook, shown } = await chatsOpened();
    act(() => void hook.current().showOlder());
    await settled();
    expect(shown()).toBe("abcd");
    hook.unmount();
    open = [];
    const again = await chatsOpened();
    expect(again.shown()).toBe("abcd");
  });
});

describe("every use of the discount codes", () => {
  it("lets the name of a client erased since go from the older uses open beneath", async () => {
    const use = (id: string, client: string | null) => ({
      id,
      at: "2026-11-20T05:00:00.000Z",
      code: "FIRSTFIT300",
      person_id: `11111111-1111-4111-8111-11111111111${id}`,
      client,
      visit: "first_fit",
      amount_off: 30_000,
      given_by: "ops",
      given_by_id: "priya.nair@maneman.in",
    });
    let uses = [use("3", "Vihaan Sood"), use("2", "Rahul Bedi"), use("1", "Kabir Sethi")];
    vi.stubGlobal(
      "fetch",
      contractChecked("ops", (url) => {
        const address = new URL(url, "https://ops.maneman.test");
        if (address.pathname !== "/api/discount-code-uses") {
          return Promise.resolve(Response.json({ error: { code: "unavailable", request_id: "r-1" } }, { status: 503 }));
        }
        const from = Number(address.searchParams.get("cursor") ?? 0);
        const next_cursor = from + 2 < uses.length ? String(from + 2) : null;
        return Promise.resolve(Response.json({ uses: uses.slice(from, from + 2), next_cursor }));
      }),
    );
    const page = document.createElement("div");
    document.body.append(page);
    const root = createRoot(page);
    const wait = (ms: number) => act(() => new Promise((resolve) => setTimeout(resolve, ms)));
    act(() => {
      root.render(createElement(EveryUse));
    });
    await wait(20);
    const older = [...page.querySelectorAll("button")].find(
      (each) => each.textContent.trim() === settings.discountCodes.uses.older,
    );
    act(() => older?.click());
    await wait(20);
    expect(page.textContent).toContain("Kabir Sethi");
    uses = [use("4", "Neha Kapoor"), use("3", "Vihaan Sood"), use("2", null), use("1", null)];
    act(dataChanged);
    await wait(300);
    expect(page.textContent).toContain("Neha Kapoor");
    expect(page.textContent).not.toMatch(/Rahul Bedi|Kabir Sethi/);
    act(() => {
      root.unmount();
    });
    page.remove();
  });
});
