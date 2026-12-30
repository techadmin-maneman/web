// The parts of the technician app the phone does not keep (apps/tech/src/lib/parts.ts): each comes as its screen opens, by
// itself once there is a network, and at a press where it did not; and a phone whose build a release replaced goes on to
// the new one, never round in a loop.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { noSignal, signIn } from "../../apps/tech/src/content.ts";
import { answered } from "./render-hook.ts";

const network = vi.hoisted(() => ({
  /** Whether a newer build was there to go on to; "nobody" where nothing answers. */
  newBuild: vi.fn<() => Promise<boolean>>(),
  loadAgain: vi.fn(),
}));
vi.mock("@maneman/web-kit/sw-update", async (original) => ({
  ...(await original<object>()),
  tookNewBuild: network.newBuild,
}));
vi.mock("@maneman/web-kit/load-or-reload", () => ({
  loadOrReload: (load: () => Promise<unknown>) =>
    load().catch((error: unknown) => {
      network.loadAgain();
      throw error;
    }),
}));

const { onlinePart, withPart } = await import("../../apps/tech/src/lib/parts.ts");
const nobody = () => Promise.reject(new TypeError("Failed to fetch"));

beforeEach(() => {
  network.newBuild.mockReset().mockImplementation(nobody);
  network.loadAgain.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("a part the phone does not keep", () => {
  it("is asked for once by two at once, and no more once it is here", async () => {
    const load = vi.fn(() => Promise.resolve("part"));
    const part = onlinePart(load);
    expect(part.here()).toBeNull();
    expect(await Promise.all([part.bring(), part.bring()])).toEqual([true, true]);
    expect(await part.bring()).toBe(true);
    expect(part.here()).toBe("part");
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("is asked for again after it did not come, with the page left as it is where nobody answers", async () => {
    const load = vi.fn<() => Promise<string>>().mockImplementationOnce(nobody).mockResolvedValue("part");
    const part = onlinePart(load);
    expect(await part.bring()).toBe(false);
    expect(network.loadAgain).not.toHaveBeenCalled();
    expect(await part.bring()).toBe(true);
  });

  it("has the page go on to a newer build where there is one, and is not asked of the old one again", async () => {
    vi.useFakeTimers();
    network.newBuild.mockResolvedValue(true);
    const load = vi.fn(nobody);
    const brought = onlinePart(load).bring();
    await vi.advanceTimersByTimeAsync(15_000);
    expect(await brought).toBe(false);
    expect(load).toHaveBeenCalledTimes(1);
    expect(network.loadAgain).not.toHaveBeenCalled();
  });

  it("is tried again, then the page loaded again, where we answer and there is no newer build", async () => {
    network.newBuild.mockResolvedValue(false);
    expect(await onlinePart(nobody).bring()).toBe(false);
    expect(network.loadAgain).toHaveBeenCalledTimes(1);
  });

  it("is given up on after 15 seconds on a signal that never answers, and drawn once it comes all the same", async () => {
    vi.useFakeTimers();
    let comes: (part: string) => void = () => undefined;
    const part = onlinePart(() => new Promise<string>((resolve) => (comes = resolve)));
    const brought = part.bring();
    await vi.advanceTimersByTimeAsync(15_000);
    expect(await brought).toBe(false);
    comes("part");
    await vi.advanceTimersByTimeAsync(0);
    expect(await part.bring()).toBe(true);
  });

  it("makes a read without it one nobody answered, and leaves a refused read as it was", async () => {
    const kit = { ok: true, body: "kit" } as const;
    const refused = { ok: false, status: 403, requestId: "r-1" } as const;
    const gone = onlinePart(nobody);
    const here = onlinePart(() => Promise.resolve("part"));
    expect(await withPart(() => Promise.resolve(kit), here)()).toEqual(kit);
    expect(await withPart(() => Promise.resolve(kit), gone)()).toEqual({ ok: false, status: 0, requestId: null });
    expect(await withPart(() => Promise.resolve(refused), gone)()).toEqual(refused);
  });
});

describe("the sign-in's place", () => {
  let page: HTMLDivElement;
  let root: Root;
  let fetched: () => Promise<{ SignIn: () => string }>;

  async function drawn(noNetwork: boolean) {
    const { SignedOut } = await import("../../apps/tech/src/login/SignedOut.tsx");
    await act(async () => {
      root.render(createElement(SignedOut, { why: "fresh", noNetwork, onSignedIn: () => Promise.resolve() }));
      await answered();
    });
  }
  const again = () => [...page.querySelectorAll("button")].find((button) => button.textContent === signIn.retry);

  beforeEach(() => {
    Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
    vi.resetModules();
    vi.doMock("../../apps/tech/src/login/SignIn.tsx", () => ({ SignIn: () => "the sign-in" }));
    fetched = nobody;
    // The file itself always comes in a test, so whether the network brings it is said here.
    vi.doMock("../../apps/tech/src/lib/parts.ts", async (original) => {
      const parts = await original<typeof import("../../apps/tech/src/lib/parts.ts")>();
      return { ...parts, onlinePart: () => parts.onlinePart(async () => (await fetched()).SignIn) };
    });
    page = document.createElement("div");
    document.body.append(page);
    root = createRoot(page);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    page.remove();
    vi.doUnmock("../../apps/tech/src/login/SignIn.tsx");
    vi.doUnmock("../../apps/tech/src/lib/parts.ts");
  });

  it("says there is no signal, under the screen's name, and has the sign-in by itself once there is a network", async () => {
    await drawn(true);
    expect(page.querySelector("h1")?.textContent).toBe(signIn.title);
    expect(page.querySelector('[role="alert"]')?.textContent).toContain(noSignal.line);
    fetched = () => Promise.resolve({ SignIn: () => "the sign-in" });
    await drawn(false);
    expect(page.textContent).toBe("the sign-in");
  });

  it("is fetched at a press, where the phone does not know it found a network", async () => {
    await drawn(true);
    fetched = () => Promise.resolve({ SignIn: () => "the sign-in" });
    await act(async () => {
      again()?.click();
      await answered();
    });
    expect(page.textContent).toBe("the sign-in");
  });
});
