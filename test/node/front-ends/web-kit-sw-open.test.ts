// Where a tap on a notification goes (packages/web-kit/sw-open.ts): the window open is asked before it is sent elsewhere,
// and left as it is where it must not be; a desk's opens a window of its own beside it. All three apps' workers go there
// by it, and a page answers to the name they ask by.

import { readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

type OpenAt = (worker: object, path: string, how?: { beside: boolean }) => Promise<void>;
// Typed as a worker's (apps/*/sw/tsconfig.json), so it is taken here by name.
const kit = "sw-open";
const { openAt, MAY_LEAVE } = (await import(`../../../packages/web-kit/${kit}.ts`)) as {
  openAt: OpenAt;
  MAY_LEAVE: string;
};

let did: string[];

/** The app's one window, which answers `answer` when asked, or nothing at all. */
function windowThat(answer: boolean | "silent") {
  return {
    url: "https://app.maneman.test/visits",
    focus: () => Promise.resolve(did.push("front")),
    navigate: (path: string) => Promise.resolve(did.push(`sent to ${path}`)),
    postMessage: ({ kind }: { kind: string }, [port]: [MessagePort]) => {
      did.push(`asked ${kind}`);
      if (answer !== "silent") port.postMessage(answer);
    },
  };
}

const worker = (windows: readonly object[]) => ({
  location: { origin: "https://app.maneman.test" },
  clients: {
    matchAll: () => Promise.resolve(windows),
    openWindow: (path: string) => Promise.resolve(did.push(`new window on ${path}`)),
  },
});

beforeEach(() => {
  did = [];
});

afterEach(() => {
  vi.useRealTimers();
});

it("opens a window with none open", async () => {
  await openAt(worker([]), "/alerts");
  expect(did).toEqual(["new window on /alerts"]);
});

it.each([false, true])("sends the window open where it may be left, beside: %s", async (beside) => {
  await openAt(worker([windowThat(true)]), "/alerts", { beside });
  expect(did.filter((each) => !each.startsWith("asked"))).toEqual(["front", "sent to /alerts"]);
});

it("brings a phone's to the front and no more in the middle of something", async () => {
  await openAt(worker([windowThat(false)]), "/alerts");
  expect(did).toEqual(["front", `asked ${MAY_LEAVE}`]);
});

it("leaves a desk's where it is, and opens another beside it", async () => {
  await openAt(worker([windowThat(false)]), "/messages", { beside: true });
  expect(did).toEqual([`asked ${MAY_LEAVE}`, "new window on /messages"]);
});

it("sends one that never answers, as a page of an older build does not", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const opening = openAt(worker([windowThat("silent")]), "/alerts");
  await vi.advanceTimersByTimeAsync(3000);
  await opening;
  expect(did.at(-1)).toBe("sent to /alerts");
});

it("is every app's way, and the page answers to the name it is asked by", () => {
  for (const path of ["apps/app/sw/alerts.ts", "apps/tech/sw/sw.ts", "apps/ops/sw/sw.ts"]) {
    const written = readFileSync(path, "utf8");
    expect(written, path).toMatch(/openAt\(self, /);
    expect(written, path).not.toMatch(/\.navigate\(/);
  }
  expect(readFileSync("packages/web-kit/mid-act.ts", "utf8")).toContain(`const MAY_LEAVE = "${MAY_LEAVE}";`);
  for (const path of ["packages/web-kit/sw-update.ts", "apps/ops/src/main.tsx"]) {
    expect(readFileSync(path, "utf8"), path).toContain("answerTheWorker();");
  }
});
