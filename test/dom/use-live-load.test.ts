// A page's data that keeps itself current (packages/ui/useLoad.ts, useLiveLoad): read again in view without the
// loading state, a failed read again keeping what is shown, and "Try again" starting from loading. And useLoad's: a
// page opened again shows its last answer while it reads, and reads again once a write lands.

import { dataChanged, forgetKept, holdReads, keeperOf, keptBody, useLiveLoad, useLoad } from "@maneman/ui/useLoad";
import { act, createElement, useCallback } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Answer = { ok: true; body: string } | { ok: false; status: number; requestId: string | null };

let page: HTMLDivElement;
let root: Root;
let answers: Answer[];
let reads: number;
let shown: { refresh: () => void; retry: () => void; answered: (body: string) => void };

const NOT_THERE: Answer = { ok: false, status: 503, requestId: "r-1" };

const load = () => {
  reads += 1;
  return Promise.resolve(answers.shift() ?? NOT_THERE);
};

function Probe() {
  const { loaded, refresh, retry, answered } = useLiveLoad(load, 20_000);
  shown = { refresh, retry, answered };
  return createElement("p", null, loaded.state === "loaded" ? loaded.value : loaded.state);
}

const settle = () => act(() => Promise.resolve());

beforeEach(() => {
  forgetKept();
  vi.useFakeTimers();
  reads = 0;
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

describe("useLiveLoad", () => {
  it("reads again in place while in view, and keeps what is shown through a read that fails", async () => {
    answers = [
      { ok: true, body: "two chats" },
      { ok: true, body: "three chats" },
      { ok: false, status: 503, requestId: "r-2" },
    ];
    act(() => {
      root.render(createElement(Probe));
    });
    expect(page.textContent).toBe("loading");
    await settle();
    expect(page.textContent).toBe("two chats");

    act(() => {
      shown.refresh();
    });
    // Never the loading state between the two.
    expect(page.textContent).toBe("two chats");
    await settle();
    expect(page.textContent).toBe("three chats");

    await act(async () => {
      await vi.advanceTimersByTimeAsync(20_000);
    });
    expect(reads).toBe(3);
    expect(page.textContent).toBe("three chats");
  });

  it("shows loading, then the failure, on Try again", async () => {
    answers = [
      { ok: false, status: 503, requestId: "r-1" },
      { ok: true, body: "one chat" },
    ];
    act(() => {
      root.render(createElement(Probe));
    });
    await settle();
    expect(page.textContent).toBe("failed");
    act(() => {
      shown.retry();
    });
    expect(page.textContent).toBe("loading");
    await settle();
    expect(page.textContent).toBe("one chat");
  });
});

describe("useLiveLoad given a write's answer", () => {
  it("shows it at once, over a read sent before it, and the next read after it", async () => {
    answers = [
      { ok: true, body: "two messages" },
      { ok: true, body: "two messages, read before the reply" },
      { ok: false, status: 503, requestId: "r-3" },
      { ok: true, body: "four messages" },
    ];
    act(() => {
      root.render(createElement(Probe));
    });
    await settle();
    act(() => {
      shown.refresh();
      shown.answered("three messages");
    });
    expect(page.textContent).toBe("three messages");
    await settle();
    expect(page.textContent).toBe("three messages");
    // A read that fails leaves it there, as it leaves whatever is shown.
    for (const then of ["three messages", "four messages"]) {
      await act(() => vi.advanceTimersByTimeAsync(20_000));
      expect(page.textContent).toBe(then);
    }
    expect(reads).toBe(4);
  });

  it("draws nothing of it once the page shows another record", async () => {
    const first = () => Promise.resolve<Answer>({ ok: true, body: "Arjun's chat" });
    const other = () => Promise.resolve<Answer>({ ok: true, body: "Rohit's chat" });
    let take: (body: string) => void = () => undefined;
    function Live({ of }: { of: () => Promise<Answer> }) {
      const { loaded, answered } = useLiveLoad(of, 20_000);
      take = answered;
      return createElement("p", null, loaded.state === "loaded" ? loaded.value : loaded.state);
    }
    act(() => {
      root.render(createElement(Live, { of: first }));
    });
    await settle();
    const sentFromFirst = take;
    act(() => {
      root.render(createElement(Live, { of: other }));
    });
    await settle();
    act(() => {
      sentFromFirst("Arjun's chat, replied to");
    });
    expect(page.textContent).toBe("Rohit's chat");
  });
});

describe("useLiveLoad while a run of writes holds reads", () => {
  const open = async () => {
    answers = [
      { ok: true, body: "three codes" },
      { ok: true, body: "one code" },
    ];
    act(() => {
      root.render(createElement(Probe));
    });
    await settle();
  };

  it("puts the timer's read off until the run is over, then reads once", async () => {
    await open();
    const letGo = holdReads();
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    expect(reads).toBe(1);
    letGo();
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(reads).toBe(2);
    expect(page.textContent).toBe("one code");
  });

  it("waits out a read slower than its timer, rather than let it go for another", async () => {
    let letGo: (body: string) => void = () => undefined;
    const slow = () => {
      reads += 1;
      return new Promise<Answer>((resolve) => {
        letGo = (body) => {
          resolve({ ok: true, body });
        };
      });
    };
    function Slow() {
      const { loaded } = useLiveLoad(slow, 20_000);
      return createElement("p", null, loaded.state === "loaded" ? loaded.value : loaded.state);
    }
    act(() => {
      root.render(createElement(Slow));
    });
    await act(() => vi.advanceTimersByTimeAsync(45_000));
    expect(reads).toBe(1);
    letGo("two chats");
    await settle();
    expect(page.textContent).toBe("two chats");
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    expect(reads).toBe(2);
  });

  it("puts off the read of a tab come back to, and still reads where the run changed nothing", async () => {
    await open();
    const letGo = holdReads();
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(reads).toBe(1);
    letGo();
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(reads).toBe(2);
    expect(page.textContent).toBe("one code");
  });
});

describe("useLiveLoad with a key", () => {
  it("keeps no answer a write was taken since: what the write took away is not shown on opening again", async () => {
    let letGo: () => void = () => undefined;
    const slow = () =>
      new Promise<Answer>((resolve) => {
        letGo = () => {
          resolve({ ok: true, body: "an erased client's chat" });
        };
      });
    function Keyed() {
      const { loaded } = useLiveLoad(slow, 20_000, "chats");
      return createElement("p", null, loaded.state);
    }
    act(() => {
      root.render(createElement(Keyed));
    });
    act(() => {
      root.render(null);
    });
    act(dataChanged);
    letGo();
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(keptBody("chats")).toBeUndefined();
  });

  it("keeps none for a page that keeps its own either, as the dispatch board does", async () => {
    const before = keeperOf("board");
    act(dataChanged);
    before("the board with an erased client on it");
    expect(keptBody("board")).toBeUndefined();
    keeperOf("board")("the board as it stands");
    expect(keptBody("board")).toBe("the board as it stands");
    await act(() => vi.advanceTimersByTimeAsync(300));
  });

  // A view changed in place, as Messages' are, shows that view's own last rows while it reads, never the view before's.
  it("shows a view gone back to its own last rows, never the view before's", async () => {
    answers = [
      { ok: true, body: "open chats" },
      { ok: true, body: "closed chats" },
    ];
    function Live({ view }: { view: string }) {
      const { loaded } = useLiveLoad(
        useCallback(() => load(), [view]),
        20_000,
        `chats ${view}`,
      );
      return createElement("p", null, loaded.state === "loaded" ? loaded.value : loaded.state);
    }
    act(() => {
      root.render(createElement(Live, { view: "open" }));
    });
    await settle();
    act(() => {
      root.render(createElement(Live, { view: "closed" }));
    });
    expect(page.textContent).toBe("loading");
    await settle();
    expect(page.textContent).toBe("closed chats");
    answers = [{ ok: true, body: "open chats, read again" }];
    act(() => {
      root.render(createElement(Live, { view: "open" }));
    });
    expect(page.textContent).toBe("open chats");
    await settle();
    expect(page.textContent).toBe("open chats, read again");
  });
});

describe("useLoad", () => {
  function Page() {
    const [loaded] = useLoad(load);
    return createElement("p", null, loaded.state === "loaded" ? loaded.value : loaded.state);
  }

  it("shows a page opened again its last answer while it reads, and reads again once a write lands", async () => {
    answers = [
      { ok: true, body: "one chat" },
      { ok: true, body: "two chats" },
      { ok: true, body: "three chats" },
    ];
    act(() => {
      root.render(createElement(Page));
    });
    await settle();
    expect(page.textContent).toBe("one chat");
    act(() => {
      root.render(createElement("p"));
    });
    act(() => {
      root.render(createElement(Page));
    });
    expect(page.textContent).toBe("one chat");
    await settle();
    expect(page.textContent).toBe("two chats");
    act(() => {
      dataChanged();
    });
    await act(() => vi.advanceTimersByTimeAsync(300));
    await settle();
    expect(page.textContent).toBe("three chats");
    expect(reads).toBe(3);
  });

  // A read made anew for each opening, as one held in useCallback is, finds its last answer by the key the page gives.
  it("shows a page whose read is made anew its last answer by its key, and never another key's", async () => {
    answers = [
      { ok: true, body: "Gurgaon's chats" },
      { ok: true, body: "Gurgaon's chats, read again" },
      { ok: true, body: "Delhi's chats" },
    ];
    function Keyed({ city }: { city: string }) {
      const [loaded] = useLoad(
        useCallback(() => load(), [city]),
        `chats ${city}`,
      );
      return createElement("p", null, loaded.state === "loaded" ? loaded.value : loaded.state);
    }
    act(() => {
      root.render(createElement(Keyed, { city: "gurgaon" }));
    });
    await settle();
    act(() => {
      root.render(createElement("p"));
    });
    act(() => {
      root.render(createElement(Keyed, { city: "gurgaon" }));
    });
    expect(page.textContent).toBe("Gurgaon's chats");
    await settle();
    expect(page.textContent).toBe("Gurgaon's chats, read again");
    act(() => {
      root.render(createElement("p"));
    });
    act(() => {
      root.render(createElement(Keyed, { city: "delhi" }));
    });
    expect(page.textContent).toBe("loading");
    await settle();
    expect(page.textContent).toBe("Delhi's chats");
  });

  // A key changed in place, as a city chosen is, keeps nothing of the last key's answer under the new one.
  it("keeps no answer under a key changed in place until that key's own read answers", async () => {
    let answer: (value: Answer) => void = () => undefined;
    answers = [{ ok: true, body: "Gurgaon's chats" }];
    function Keyed({ city }: { city: string }) {
      const [loaded] = useLoad(
        useCallback(() => (city === "gurgaon" ? load() : new Promise<Answer>((resolve) => (answer = resolve))), [city]),
        `chats ${city}`,
      );
      return createElement("p", null, loaded.state === "loaded" ? loaded.value : loaded.state);
    }
    act(() => {
      root.render(createElement(Keyed, { city: "gurgaon" }));
    });
    await settle();
    act(() => {
      root.render(createElement(Keyed, { city: "delhi" }));
    });
    await settle();
    act(() => {
      root.render(createElement("p"));
    });
    answer({ ok: true, body: "Delhi's chats" });
    act(() => {
      root.render(createElement(Keyed, { city: "delhi" }));
    });
    expect(page.textContent).not.toBe("Gurgaon's chats");
  });

  it("waits for a run of writes to let go before it reads again, whoever else still holds it", async () => {
    answers = [
      { ok: true, body: "one chat" },
      { ok: true, body: "two chats" },
    ];
    act(() => {
      root.render(createElement(Page));
    });
    await settle();
    const [one, other] = [holdReads(), holdReads()];
    act(() => {
      dataChanged();
    });
    one();
    // Let go twice, as a run over and its page closed, it lets go of no one else's.
    one();
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(reads).toBe(1);
    other();
    await act(() => vi.advanceTimersByTimeAsync(300));
    await settle();
    expect(page.textContent).toBe("two chats");
  });

  it("waits for an open sheet to close before it reads again, so what is being done there is not redrawn", async () => {
    answers = [
      { ok: true, body: "one chat" },
      { ok: true, body: "two chats" },
    ];
    act(() => {
      root.render(createElement(Page));
    });
    await settle();
    const sheet = document.createElement("dialog");
    sheet.setAttribute("open", "");
    document.body.append(sheet);
    act(() => {
      dataChanged();
    });
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(page.textContent).toBe("one chat");
    sheet.remove();
    await act(() => vi.advanceTimersByTimeAsync(300));
    await settle();
    expect(page.textContent).toBe("two chats");
  });
});
