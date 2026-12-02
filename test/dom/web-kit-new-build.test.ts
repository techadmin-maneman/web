// How an open page learns of a release (packages/web-kit/new-build.ts; docs/decisions/0350-the-consoles-speed.md): it
// reads the host's build.json when it comes back into view and every two minutes, and says so once the host serves
// another build than its own, so its next move loads afresh rather than ask for files the release removed.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { watchBuild } from "../../packages/web-kit/new-build.ts";

let hosted: string | null;
let asked: number;

/** The host's build as build.json gives it: null where it cannot be read. */
const served = () => {
  asked += 1;
  return Promise.resolve(hosted);
};

function pageRuns(version: string): void {
  const meta = document.createElement("meta");
  meta.name = "mm-version";
  meta.content = version;
  document.head.append(meta);
}

const comesBack = async () => {
  document.dispatchEvent(new Event("visibilitychange"));
  await vi.advanceTimersByTimeAsync(0);
};

beforeEach(() => {
  vi.useFakeTimers();
  asked = 0;
  hosted = "c0ffee";
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
});

afterEach(() => {
  document.head.querySelector('meta[name="mm-version"]')?.remove();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("an open page", () => {
  it("says nothing while the host serves its own build, and says once that a release went out", async () => {
    pageRuns("c0ffee");
    const told = vi.fn();
    const stop = watchBuild(told, served);
    await comesBack();
    expect(told).not.toHaveBeenCalled();

    hosted = "decade";
    await vi.advanceTimersByTimeAsync(2 * 60_000);
    expect(told).toHaveBeenCalledTimes(1);
    await comesBack();
    expect(told).toHaveBeenCalledTimes(1);
    stop();
  });

  it("takes a build.json it cannot read as no news", async () => {
    pageRuns("c0ffee");
    hosted = null;
    const told = vi.fn();
    const stop = watchBuild(told, served);
    await comesBack();
    expect(asked).toBe(1);
    expect(told).not.toHaveBeenCalled();
    stop();
  });

  it("never asks on a page built without a commit", async () => {
    pageRuns("unversioned");
    const told = vi.fn();
    const stop = watchBuild(told, served);
    await comesBack();
    expect(asked).toBe(0);
    stop();
  });
});
