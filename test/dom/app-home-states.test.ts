// When the client app may ask for Home (apps/app/src/api.ts, App.tsx): while somebody is in, and once to find out whether
// they are. Whatever the phone says of its signal, whichever timer comes round, nothing else is sent, and none is kept.

import { act } from "react";
import { beforeEach, describe, expect, it } from "vitest";
import { states } from "../../apps/app/src/content.ts";
import { forgetSignedOut, signedOutHere } from "../../apps/app/src/lib/signed-out.ts";
import { me, net, pass } from "./app-home-network.ts";
import {
  api,
  booked,
  close,
  open,
  openAgainOffline,
  openBeside,
  press,
  seen,
  session,
  shown,
  signIn,
} from "./app-home-page.ts";

const says =
  (name: string, by: EventTarget = window) =>
  () => {
    act(() => {
      by.dispatchEvent(new Event(name));
    });
  };
const turnsTo = (state: "hidden" | "visible") => () => {
  Reflect.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
  says("visibilitychange", document)();
};
/** A reading of Home by a timer: a screen's own where one was drawn, still going once the session has ended. */
let timer: () => void;
beforeEach(() => {
  timer = () => void api.api.me();
});
const EVENTS: Readonly<Record<string, () => void>> = {
  online: says("online"),
  offline: says("offline"),
  timer: () => {
    timer();
  },
  hidden: turnsTo("hidden"),
  shown: turnsTo("visible"),
  "a write": () => void booked(),
};

/** Every one of them, twice, long enough for each try after it, on a cookie the API would still take. */
async function everything(): Promise<void> {
  for (const event of [...Object.values(EVENTS), ...Object.values(EVENTS)]) {
    event();
    await pass(200);
  }
  await pass(15_000);
}
const atLogin = () => document.querySelector("#sign-in") !== null;
const nothingSent = (since: number) => {
  expect([net.homesAsked - since, net.homesKept.size]).toEqual([0, 0]);
};

/** The app closed on a log out that never reached the API, and opened again. */
async function openedOwing(): Promise<void> {
  await open();
  [net.write, net.readsTake] = ["unsent", [null]];
  void session().logOut();
  await pass(500);
  close();
  net.readsTake = [100];
}

describe.each([
  { ends: "slowly", write: "taken", takes: 5_000 },
  { ends: "lost", write: "unsent", takes: 5_000 },
  { ends: "lost once done", write: "lost", takes: 5_000 },
  { ends: "failed", write: "failed", takes: 5_000 },
  { ends: "refused", write: "refused", takes: 5_000 },
] as const)("a log out still owed, $ends", ({ write, takes }) => {
  it.each(Object.keys(EVENTS).filter((name) => name !== "a write"))("has no Home read or kept on %s", async (name) => {
    await openedOwing();
    [net.write, net.writeTakes] = [write, takes];
    const since = net.homesAsked;
    await open(200);
    expect([shown(), atLogin()]).toEqual([null, false]);
    EVENTS[name]?.();
    await pass(25_000);
    expect(atLogin()).toBe(true);
    nothingSent(since);
    EVENTS[name]?.();
    await pass(15_000);
    nothingSent(since);
  });
});

it("empties the phone again once the log out it owed has ended", async () => {
  await openedOwing();
  [net.write, net.writeTakes] = ["unsent", 1_000];
  await open(200);
  // A read of the closed page's, slow to begin.
  net.homesKept.set("/api/me", Response.json({}));
  await pass(1_500);
  expect([atLogin(), net.homesKept.size]).toEqual([true, 0]);
});

it("opens on the login though another window read Home, and took them for in, before the log out was done", async () => {
  await openedOwing();
  [net.write, net.writeTakes] = ["taken", 1_000];
  await open(200);
  // What the other window's read leaves on the phone: a copy, and no mark.
  net.homesKept.set("/api/me", Response.json(me()));
  forgetSignedOut();
  await pass(1_500);
  await openAgainOffline();
  expect([seen.drawn, net.homesKept.size, atLogin()]).toEqual([[], 0, true]);
});

it("sends no read of Home from the login, whatever comes, on a cookie still good", async () => {
  await open();
  timer = session().refresh;
  void session().logOut();
  await pass(500);
  net.isIn = true;
  const since = net.homesAsked;
  await everything();
  expect(atLogin()).toBe(true);
  nothingSent(since);
});

it("sends no read of Home from the error state, but as it is tried again", async () => {
  net.readsTake = [null];
  await open();
  net.readsTake = [100];
  const since = net.homesAsked;
  await everything();
  expect(shown()).toBe(states.error.title);
  nothingSent(since);
  act(() => {
    document.querySelector("button")?.click();
  });
  await pass(500);
  expect([shown(), net.homesAsked - since]).toEqual(["Home++", 1]);
});

it("sends the one read that finds out, and no other, while the app opens", async () => {
  net.readsTake = [3_000];
  await open(200);
  for (const [name, event] of Object.entries(EVENTS)) if (name !== "a write") event();
  await pass(1_000);
  expect(net.homesAsked).toBe(1);
  await pass(3_000);
  expect(shown()).toBe("Home");
});

it("reads Home for one signed in as the signal returns, by a timer and after a press", async () => {
  await open();
  for (const read of [says("online"), session().refresh, () => void press()]) {
    const since = net.homesAsked;
    read();
    await pass(1_000);
    expect(net.homesAsked).toBeGreaterThan(since);
  }
  expect([shown(), net.homesKept.size]).toEqual(["Home+", 1]);
});

it("stops trying as the session ends, and does not go on in the next person’s", async () => {
  await open();
  net.readsTake = [null];
  EVENTS.online?.();
  await pass(300);
  void session().logOut();
  await pass(300);
  net.readsTake = [100];
  const since = net.homesAsked;
  signIn();
  await pass(20_000);
  expect([shown(), net.homesAsked - since]).toEqual(["Home", 1]);
});

/** The next person in, on a phone not marked, which opens on their Home with no signal. */
async function theirsStays(): Promise<void> {
  expect([atLogin(), shown(), signedOutHere()]).toEqual([false, "Home", false]);
  await openAgainOffline();
  expect([atLogin(), shown()]).toEqual([false, "Home"]);
}

describe.each([
  { at: "in", takes: 100 },
  { at: "still being found", takes: 3_000 },
])("the next person $at", ({ takes }) => {
  it("stays in as a call of the last one’s is answered that the session is over", async () => {
    await open();
    [net.write, net.writeTakes] = ["ended", 2_000];
    void booked();
    await pass(200);
    [net.write, net.writeTakes] = ["taken", 100];
    void session().logOut();
    await pass(300);
    net.readsTake = [takes];
    signIn();
    await pass(700);
    // The last one's session is over; theirs is not.
    await pass(100);
    net.isIn = true;
    await pass(5_000);
    await theirsStays();
  });

  it.each(["taken", "lost", "failed", "denied"] as const)(
    "stays in as the last one’s log out is answered late: %s",
    async (write) => {
      await open();
      [net.write, net.writeTakes] = [write, 2_000];
      void session().logOut();
      await pass(200);
      // Another call finds the session over first.
      net.isIn = false;
      session().refresh();
      await pass(300);
      expect(atLogin()).toBe(true);
      net.readsTake = [takes];
      signIn();
      await pass(6_000);
      await theirsStays();
    },
  );
});

it("keeps the next person’s Home as the last one’s read of it is answered that the session is over", async () => {
  await open();
  [net.isIn, net.readsTake] = [false, [2_000]];
  session().refresh();
  await pass(100);
  void session().logOut();
  await pass(300);
  net.readsTake = [100];
  signIn();
  await pass(3_000);
  await theirsStays();
});

it("shows the login on the next person’s own session’s end", async () => {
  await open();
  void session().logOut();
  await pass(300);
  signIn();
  await pass(500);
  net.isIn = false;
  session().refresh();
  await pass(500);
  expect([atLogin(), signedOutHere(), net.homesKept.size]).toEqual([true, true, 0]);
});

describe("two windows, a log out in doubt in one and being finished by the other", () => {
  /** The first window, in doubt, and the second opened beside it, whose log out ends as said. */
  async function bothOpen(write: typeof net.write, takes: number) {
    await open();
    [net.write, net.readsTake] = ["unsent", [null]];
    const first = session();
    void first.logOut();
    await pass(500);
    [net.write, net.writeTakes, net.readsTake] = [write, takes, [100]];
    await openBeside(200);
    expect(atLogin()).toBe(false);
    return first;
  }
  const opensOnTheLogin = async () => {
    await openAgainOffline();
    expect([atLogin(), seen.drawn, net.homesKept.size]).toEqual([true, [], 0]);
  };

  it("opens on the login, once both are closed", async () => {
    const first = await bothOpen("taken", 4_000);
    first.refresh();
    await pass(500);
    // The first has read their Home, before the API has done the log out.
    expect(net.homesKept.size).toBe(1);
    await pass(4_000);
    expect([atLogin(), signedOutHere(), net.homesKept.size]).toEqual([true, true, 0]);
    await opensOnTheLogin();
  });

  it("opens on the login, the second closed before its log out was answered", async () => {
    const first = await bothOpen("taken", 4_000);
    first.refresh();
    await pass(500);
    expect(net.homesKept.size).toBe(1);
    await opensOnTheLogin();
  });

  it("opens on the login, the first’s read answered after the second has ended", async () => {
    const first = await bothOpen("taken", 2_000);
    net.readsTake = [4_000];
    first.refresh();
    await pass(6_000);
    await opensOnTheLogin();
  });

  it.each(["unsent", "denied"] as const)(
    "opens on the login, log out pressed again in the first: %s",
    async (again) => {
      const first = await bothOpen("taken", 8_000);
      [net.write, net.writeTakes] = [again, 100];
      void first.logOut();
      await pass(300);
      first.refresh();
      await pass(500);
      expect(net.homesKept.size).toBe(1);
      await opensOnTheLogin();
    },
  );

  it("still owes the log out where neither reached the API", async () => {
    const first = await bothOpen("unsent", 2_000);
    await pass(2_500);
    expect(atLogin()).toBe(true);
    [net.write, net.writeTakes] = ["unsent", 100];
    void first.logOut();
    await pass(300);
    first.refresh();
    await pass(500);
    close();
    net.write = "taken";
    const since = net.homesAsked;
    await open();
    expect([atLogin(), seen.drawn, net.isIn]).toEqual([true, [], false]);
    nothingSent(since);
  });
});

it("opens on the login where a log out was done unheard, and one pressed after it denied", async () => {
  await open();
  [net.write, net.readsTake] = ["lost", [null]];
  void session().logOut();
  await pass(200);
  net.write = "denied";
  void session().logOut();
  await pass(300);
  await openAgainOffline();
  expect([atLogin(), seen.drawn]).toEqual([true, []]);
});

it("stays in after a log out denied, on a phone not marked", async () => {
  await open();
  net.write = "denied";
  void session().logOut();
  await pass(300);
  expect([shown(), signedOutHere()]).toEqual(["Home", false]);
});
