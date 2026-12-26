// The hooks every app's screens are built on (packages/ui): one thing at a time on a double tap, an async read that
// always settles, and a page's load with "Try again".

import { act } from "react";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { useAsync, valueOr } from "../../packages/ui/useAsync.ts";
import { dataChanged, useHeldReads, useLoad, valueOfLoad, type Answered } from "../../packages/ui/useLoad.ts";
import { useOneAtATime } from "../../packages/ui/useOneAtATime.ts";
import { usePressed } from "../../packages/ui/usePressed.ts";
import { renderHook, settled, type Rendered } from "./render-hook.ts";

const mounted: Rendered<unknown>[] = [];
const render = <T, P = undefined>(hook: (props: P) => T, props?: P) => {
  const rendered = renderHook(hook, props);
  mounted.push(rendered);
  return rendered;
};

afterEach(() => {
  for (const rendered of mounted.splice(0)) rendered.unmount();
});

/** A promise and the hands that settle it. */
function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (error: unknown) => void = () => undefined;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

describe("one thing at a time", () => {
  it("runs a second tap’s work only once the first has finished, and says it is busy meanwhile", async () => {
    const hook = render(() => useOneAtATime());
    const first = deferred<undefined>();
    let runs = 0;
    const work = async () => {
      runs += 1;
      await first.promise;
    };

    let running: Promise<void> = Promise.resolve();
    act(() => {
      running = hook.current()[1](work);
      void hook.current()[1](work);
    });
    expect(runs).toBe(1);
    expect(hook.current()[0]).toBe(true);

    await act(async () => {
      first.resolve(undefined);
      await running;
    });
    expect(hook.current()[0]).toBe(false);
  });

  it("is free again after work that threw", async () => {
    const hook = render(() => useOneAtATime());
    await act(async () => {
      await hook
        .current()[1](() => Promise.reject(new Error("no signal")))
        .catch(() => undefined);
    });
    expect(hook.current()[0]).toBe(false);
  });
});

describe("an async read", () => {
  it("is pending, then done with its value", async () => {
    const read = deferred<number>();
    const reader = () => read.promise;
    const hook = render(() => useAsync(reader));
    expect(hook.current()[0]).toEqual({ state: "pending" });
    read.resolve(7);
    await settled();
    expect(valueOr(hook.current()[0], 0)).toBe(7);
  });

  // A read that rejected left the screen waiting for ever.
  it("settles as failed when it rejects, so no screen waits for ever", async () => {
    const reader = () => Promise.reject(new Error("the store would not open"));
    const hook = render(() => useAsync(reader));
    await settled();
    expect(hook.current()[0]).toMatchObject({ state: "failed" });
    expect(valueOr(hook.current()[0], "nothing")).toBe("nothing");
  });

  it("reads again when what it watches changes, keeping the last answer meanwhile", async () => {
    let calls = 0;
    const reader = () => Promise.resolve((calls += 1));
    const hook = render((watch: number) => useAsync(reader, watch), 1);
    await settled();
    expect(valueOr(hook.current()[0], 0)).toBe(1);

    hook.rerender(2);
    expect(valueOr(hook.current()[0], 0)).toBe(1);
    await settled();
    expect(valueOr(hook.current()[0], 0)).toBe(2);
  });
});

describe("a page’s load", () => {
  it("is the API’s answer, a not-found apart from any other failure, and loads again on retry", async () => {
    let answer: { ok: true; body: string } | { ok: false; status: number; requestId: string | null } = {
      ok: false,
      status: 404,
      requestId: "r1",
    };
    const load = () => Promise.resolve(answer);
    const hook = render(() => useLoad(load));
    await settled();
    expect(hook.current()[0]).toEqual({ state: "failed", notFound: true, requestId: "r1" });

    answer = { ok: true, body: "the visits" };
    act(() => {
      hook.current()[1]();
    });
    expect(hook.current()[0]).toEqual({ state: "loading" });
    await settled();
    expect(hook.current()[0]).toEqual({ state: "loaded", value: "the visits" });
  });

  it("fails as unanswered when its call throws", async () => {
    const load = () => Promise.reject(new TypeError("Failed to fetch"));
    const hook = render(() => useLoad(load));
    await settled();
    expect(hook.current()[0]).toEqual({ state: "failed", notFound: false, requestId: null });
  });

  it("keeps its answer’s identity from one render to the next", async () => {
    const load = () => Promise.resolve({ ok: true as const, body: 1 });
    const hook = render((_render: number) => useLoad(load), 0);
    await settled();
    const first = hook.current()[0];
    hook.rerender(1);
    expect(hook.current()[0]).toBe(first);
  });

  it("shows a write’s answer at once, and what is read after it once that comes", async () => {
    vi.useFakeTimers();
    onTestFinished(() => void vi.useRealTimers());
    const reads = [deferred<Answered<string>>(), deferred<Answered<string>>()];
    let asked = 0;
    const load = () => reads[asked++]?.promise ?? Promise.reject(new Error("read too often"));
    const hook = render(() => useLoad(load));
    await act(async () => {
      reads[0]?.resolve({ ok: true, body: "as it opened" });
      await Promise.resolve();
    });

    act(() => {
      dataChanged();
      hook.current()[2]("as the write left it");
    });
    expect(hook.current()[0]).toEqual({ state: "loaded", value: "as the write left it" });
    act(() => {
      vi.advanceTimersByTime(250);
    });
    expect(asked).toBe(2);
    await act(async () => {
      reads[1]?.resolve({ ok: true, body: "as it stands" });
      await Promise.resolve();
    });
    expect(hook.current()[0]).toEqual({ state: "loaded", value: "as it stands" });
  });

  it("keeps a write’s answer over a read sent before it", async () => {
    const before = deferred<Answered<string>>();
    const load = () => before.promise;
    const hook = render(() => useLoad(load));
    act(() => {
      hook.current()[2]("as the write left it");
    });
    await act(async () => {
      before.resolve({ ok: true, body: "as it was" });
      await before.promise;
    });
    expect(hook.current()[0]).toEqual({ state: "loaded", value: "as the write left it" });
  });

  /**
   * A page opened and written from, each read after that answered in turn: what it shows once the read that follows
   * its write has come, or the one that follows `another` write, of which the page is told nothing.
   */
  const afterAWrite = async (later: readonly Answered<string>[]) => {
    vi.useFakeTimers();
    onTestFinished(() => void vi.useRealTimers());
    const answers: Answered<string>[] = [{ ok: true, body: "as it opened" }, ...later];
    const load = () => Promise.resolve(answers.shift() ?? { ok: false as const, status: 500, requestId: "too many" });
    const hook = render(() => useLoad(load));
    await act(async () => {
      await Promise.resolve();
    });
    act(() => {
      dataChanged();
      hook.current()[2]("as the write left it");
    });
    const read = async (another?: "another") => {
      await act(async () => {
        if (another !== undefined) dataChanged();
        await vi.advanceTimersByTimeAsync(250);
      });
      return hook.current()[0];
    };
    return { read, load };
  };
  const noSignal: Answered<string> = { ok: false, status: 0, requestId: null };
  const down: Answered<string> = { ok: false, status: 503, requestId: "req-1" };
  const failed = (requestId: string | null) => ({ state: "failed", notFound: false, requestId });

  it("keeps a write’s answer where the read after it gets none, until another write changes it unseen", async () => {
    const { read } = await afterAWrite([noSignal, down]);
    expect(await read()).toEqual({ state: "loaded", value: "as the write left it" });
    expect(await read("another")).toEqual(failed("req-1"));
  });

  it("says a read failed once one after the write has come", async () => {
    const { read } = await afterAWrite([{ ok: true, body: "as it stands" }, down]);
    expect(await read()).toEqual({ state: "loaded", value: "as it stands" });
    expect(await read("another")).toEqual(failed("req-1"));
  });

  it("shows a read refused after a write, and nothing of what it was when it is opened again", async () => {
    const { read, load } = await afterAWrite([{ ok: false, status: 403, requestId: "req-2" }, down]);
    expect(await read()).toEqual(failed("req-2"));
    expect(render(() => useLoad(load)).current()[0]).toEqual({ state: "loading" });
  });

  it("shows a failure to a page asked again from loading, not the write’s answer from before", async () => {
    const answers: Answered<string>[] = [{ ok: true, body: "as it opened" }];
    const load = () => Promise.resolve(answers.shift() ?? { ok: false as const, status: 503, requestId: "req-2" });
    const hook = render(() => useLoad(load));
    await settled();
    act(() => {
      hook.current()[2]("as the write left it");
    });
    act(() => {
      hook.current()[1]();
    });
    await settled();
    expect(hook.current()[0]).toEqual({ state: "failed", notFound: false, requestId: "req-2" });
  });

  describe("given what a write changes", () => {
    type Days = readonly string[];
    const without = (gone: string) => (days: Days) => days.filter((day) => day !== gone);
    /** A page open on two days, and each of its later reads to answer by hand. */
    const opened = async () => {
      vi.useFakeTimers();
      onTestFinished(() => void vi.useRealTimers());
      const reads: ReturnType<typeof deferred<Answered<Days>>>[] = [];
      const load = () => {
        const read = deferred<Answered<Days>>();
        reads.push(read);
        return read.promise;
      };
      const hook = render(() => useLoad<Days>(load));
      const answer = async (nth: number, ...days: string[]) => {
        await act(async () => {
          reads[nth]?.resolve({ ok: true, body: days });
          await Promise.resolve();
          await Promise.resolve();
        });
      };
      await answer(0, "Diwali", "Holi");
      const settle = () => {
        act(() => {
          vi.advanceTimersByTime(250);
        });
      };
      return { hook, reads, answer, settle, shown: () => valueOfLoad(hook.current()[0]) };
    };

    it("makes it to what is shown by then, a change after another to what that one left", async () => {
      const { hook, answer, settle, shown } = await opened();
      const change = hook.current()[2];
      act(() => {
        dataChanged();
      });
      settle();
      await answer(1, "Diwali", "Holi", "Christmas");
      act(() => {
        change(without("Holi"));
        change((days) => [...days, "Eid"]);
      });
      expect(shown()).toEqual(["Diwali", "Christmas", "Eid"]);
    });

    it("keeps it over a read sent before it, until one sent after", async () => {
      const { hook, reads, answer, settle, shown } = await opened();
      act(() => {
        dataChanged();
      });
      settle();
      expect(reads).toHaveLength(2);
      act(() => {
        dataChanged();
        hook.current()[2](without("Holi"));
      });
      await answer(1, "Diwali", "Holi");
      expect(shown()).toEqual(["Diwali"]);
      settle();
      await answer(2, "Diwali", "Eid");
      expect(shown()).toEqual(["Diwali", "Eid"]);
    });

    it("reads itself again only once the read asked for is answered, which would be drawn over the newer", async () => {
      const { hook, reads, answer, settle, shown } = await opened();
      act(() => {
        dataChanged();
        void hook.current()[3]();
      });
      settle();
      expect(reads).toHaveLength(2);
      await answer(1, "Diwali");
      settle();
      await answer(2, "Diwali", "Eid");
      expect(shown()).toEqual(["Diwali", "Eid"]);
    });

    it("says a read failed where the change was made to a page that had missed the write before it", async () => {
      const { hook, reads, settle, shown } = await opened();
      const none = async (nth: number) => {
        await act(async () => {
          reads[nth]?.resolve({ ok: false, status: 0, requestId: null });
          await Promise.resolve();
          await Promise.resolve();
        });
      };
      act(() => {
        dataChanged();
        void hook.current()[3]();
      });
      act(() => {
        dataChanged();
        hook.current()[2](without("Holi"));
      });
      expect(shown()).toEqual(["Diwali"]);
      await none(1);
      settle();
      await none(2);
      expect(hook.current()[0]).toEqual({ state: "failed", notFound: false, requestId: null });
    });

    it("lets other pages read once the page asking again is left, its read unanswered", async () => {
      const { hook, settle } = await opened();
      act(() => {
        dataChanged();
        void hook.current()[3]();
      });
      hook.unmount();
      const load = vi.fn(() => Promise.resolve<Answered<Days>>({ ok: true, body: ["Holi"] }));
      render(() => useLoad<Days>(load));
      settle();
      expect(load).toHaveBeenCalledTimes(2);
      await act(async () => {
        await Promise.resolve();
      });
    });

    it("has nothing to change until the page is read", async () => {
      const load = () => new Promise<Answered<Days>>(() => undefined);
      const hook = render(() => useLoad<Days>(load));
      act(() => {
        hook.current()[2](without("Holi"));
      });
      expect(hook.current()[0]).toEqual({ state: "loading" });
      await settled();
    });

    it("reads again at once where asked, over a drawer, and lets go of that read once something else is written", async () => {
      const { hook, reads, answer, settle, shown } = await opened();
      const drawer = document.createElement("dialog");
      drawer.open = true;
      document.body.append(drawer);
      const reread = hook.current()[3];
      act(() => void reread());
      expect(reads).toHaveLength(2);
      await answer(1, "Diwali", "Holi", "Eid");
      expect(shown()).toEqual(["Diwali", "Holi", "Eid"]);

      act(() => void reread());
      act(() => {
        dataChanged();
        hook.current()[2](without("Diwali"));
      });
      await answer(2, "Diwali", "Holi", "Eid");
      expect(shown()).toEqual(["Holi", "Eid"]);
      settle();
      expect(reads).toHaveLength(3);
      drawer.remove();
      settle();
      expect(reads).toHaveLength(4);
    });
  });

  it("draws nothing of a write answered once the page shows another record", async () => {
    const reads = { a: deferred<Answered<string>>(), b: deferred<Answered<string>>() };
    const loads = { a: () => reads.a.promise, b: () => reads.b.promise };
    const hook = render((of: "a" | "b") => useLoad(loads[of]), "a" as const);
    const writeOnA = hook.current()[2];
    hook.rerender("b");
    act(() => {
      writeOnA("A, as the write left it");
    });
    expect(hook.current()[0]).not.toEqual({ state: "loaded", value: "A, as the write left it" });
    await act(async () => {
      reads.b.resolve({ ok: true, body: "B" });
      await reads.b.promise;
    });
    expect(hook.current()[0]).toEqual({ state: "loaded", value: "B" });
  });
});

describe("several writes with reads held", () => {
  /** A page that counts its reads, and another whose writes hold them. */
  function opened() {
    vi.useFakeTimers();
    onTestFinished(() => {
      vi.useRealTimers();
    });
    let reads = 0;
    const load = () => Promise.resolve({ ok: true as const, body: (reads += 1) });
    render(() => useLoad(load));
    const writer = renderHook(() => useHeldReads());
    /** How many reads a write brings, once it has settled. */
    const readsOfAWrite = async () => {
      const before = reads;
      await act(async () => {
        dataChanged();
        await vi.advanceTimersByTimeAsync(600);
      });
      return reads - before;
    };
    const begin = (run = writer.current()) => {
      const out = deferred<undefined>();
      const over = run(() => out.promise);
      return async () => {
        out.resolve(undefined);
        await act(() => over);
      };
    };
    return { writer, readsOfAWrite, begin };
  }

  it("holds them until the last of two runs that overlap is over", async () => {
    const { writer, readsOfAWrite, begin } = opened();
    const [first, second] = [begin(), begin()];
    await first();
    expect(await readsOfAWrite()).toBe(0);
    await second();
    expect(await readsOfAWrite()).toBe(1);
    writer.unmount();
  });

  it("lets every run go as its page closes, and holds none for one begun after", async () => {
    const { writer, readsOfAWrite, begin } = opened();
    const run = writer.current();
    const [first, second] = [begin(), begin()];
    expect(await readsOfAWrite()).toBe(0);
    writer.unmount();
    expect(await readsOfAWrite()).toBe(1);
    const late = begin(run);
    expect(await readsOfAWrite()).toBe(1);
    for (const over of [first, second, late]) await over();
    expect(await readsOfAWrite()).toBe(1);
  });
});

describe("usePressed", () => {
  const drawn = (rendered: Rendered<ReturnType<typeof usePressed>>, waits = false) =>
    (["yes", "no"] as const).map((name) => {
      const { busy, settling, disabled } = rendered.current()(name, () => undefined, name === "no" && waits);
      return { busy, settling, disabled };
    });
  const free = { busy: false, settling: false, disabled: false };
  const waiting = { ...free, settling: true };
  const off = { ...free, disabled: true };

  it("runs what the button does", () => {
    const does = vi.fn();
    const rendered = render(usePressed, false);
    act(() => {
      rendered.current()("yes", does).onClick();
    });
    expect(does).toHaveBeenCalledTimes(1);
  });

  it("makes the one pressed busy and the others wait, none of them off, until it is answered", () => {
    const rendered = render(usePressed, false);
    expect(drawn(rendered)).toEqual([free, free]);
    act(() => {
      rendered
        .current()("no", () => undefined)
        .onClick();
    });
    rendered.rerender(true);
    expect(drawn(rendered)).toEqual([waiting, { ...free, busy: true }]);
    rendered.rerender(false);
    expect(drawn(rendered)).toEqual([free, free]);
  });

  it("makes them all wait for what another part of the screen sends, whatever was pressed before", () => {
    const rendered = render(usePressed, false);
    act(() => {
      rendered
        .current()("yes", () => undefined)
        .onClick();
    });
    rendered.rerender(true);
    rendered.rerender(false);
    rendered.rerender(true);
    expect(drawn(rendered)).toEqual([waiting, waiting]);
  });

  it("turns one off for a reason of its own, while another is sending too", () => {
    const rendered = render(usePressed, false);
    expect(drawn(rendered, true)).toEqual([free, off]);
    act(() => {
      rendered
        .current()("yes", () => undefined)
        .onClick();
    });
    rendered.rerender(true);
    expect(drawn(rendered, true)).toEqual([{ ...free, busy: true }, off]);
  });
});
