// The server a call's page is tested against (./ops-call.test.ts): it keeps the call, its reviews and those that wait as
// the API does, and loses or holds an answer where a test asks it to. Everything in it is made up.

import { vi } from "vitest";
import type { Call, Verdict } from "../../apps/ops/src/calls/calls-api.ts";
import { forgetKept } from "../../packages/ui/useLoad.ts";
import { contractChecked } from "./contract-fetch.ts";
import { CALL, listed, NEHA, NOW, refused, reviewed, WHOAMI } from "./ops-call-fixtures.ts";

interface Server {
  /** The call as it stands, those that wait, and what was sent. */
  call: Call;
  waiting: string[];
  sent: { path: string; body: Record<string, unknown> }[];
  /** Runs before the next write is looked at, as somebody else's would. */
  first: (() => void) | null;
  /** Whether the next write's answer is lost, and how many of the next reads of the call are. */
  isLost: boolean;
  deaf: number;
  /** What a review's answer waits for, and what the call's own read does, where they are slow. */
  slow: Promise<unknown> | null;
  slowRead: Promise<unknown> | null;
  /** How many reviews the page's own presses made, apart from any of Neha's in another tab; and the last of them. */
  saves: number;
  mine: string;
  /** The writes made, by the key each went with: one sent again with its key is answered as it was, and not made twice. */
  made: Set<string>;
}
const fresh = (): Server => ({
  ...{ call: CALL, waiting: ["c-0", "c-1", "c-2"], sent: [], first: null, isLost: false, deaf: 0 },
  ...{ slow: null, slowRead: null, saves: 0, mine: "", made: new Set() },
});
export const server: Server = fresh();

/** Reviews the call, which waits no more. */
export function review(verdict: Verdict, by: string): void {
  server.call = reviewed(server.call, verdict, by);
  server.waiting = server.waiting.filter((id) => id !== server.call.id);
}

interface Given {
  readonly over?: number;
  readonly verdict?: Verdict;
  readonly note?: string;
  readonly part?: string;
}
function write(path: string, given: Given, key: string): Response {
  server.first?.();
  server.first = null;
  if (server.made.has(key)) return new Response(null, { status: 204 });
  if (path.endsWith("/note")) {
    server.call = { ...server.call, notes: [...server.call.notes, { note: given.note ?? "", by: NEHA, at: NOW }] };
  } else if (path.endsWith("/keep-caller")) {
    if (given.part?.includes("Rohan") === true) return refused("invalid_request", 400, ["part.person"]);
  } else if (given.verdict !== undefined) {
    const same = JSON.stringify(given);
    if (given.over !== server.call.reviews) {
      if (server.mine !== same || given.over !== server.call.reviews - 1) return refused("superseded", 409);
    } else {
      review(given.verdict, NEHA);
      server.mine = same;
      server.saves += 1;
    }
  }
  server.made.add(key);
  return new Response(null, { status: 204 });
}

/** Answers the page from the beginning again, nothing it read before kept. */
export function serveCall(): void {
  forgetKept();
  Object.assign(server, fresh());
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", (url: string, init?: RequestInit) => {
      const { pathname, searchParams } = new URL(url, "https://ops.maneman.test");
      if ((init?.method ?? "GET") === "GET") {
        if (pathname === "/api/whoami") return Promise.resolve(Response.json(WHOAMI));
        if (pathname === "/api/calls/c-1" && server.deaf > 0) {
          server.deaf -= 1;
          return Promise.reject(new TypeError("offline"));
        }
        if (pathname === "/api/calls/c-1")
          return Promise.resolve(server.slowRead).then(() => Response.json({ call: server.call }));
        if (pathname !== "/api/calls") return Promise.reject(new TypeError("offline"));
        const shown = searchParams.get("tab") === "reviewed" ? [] : server.waiting.map(listed);
        return Promise.resolve(Response.json({ waiting: server.waiting.length, more: false, calls: shown }));
      }
      const body = JSON.parse(typeof init?.body === "string" ? init.body : "{}") as Given;
      server.sent.push({ path: pathname, body: { ...body } });
      const answer = write(pathname, body, new Headers(init?.headers).get("Idempotency-Key") ?? "");
      if (!server.isLost) return Promise.resolve(server.slow).then(() => answer);
      server.isLost = false;
      return Promise.reject(new TypeError("the answer was lost"));
    }),
  );
}
