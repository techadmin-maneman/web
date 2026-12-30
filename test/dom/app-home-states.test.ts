// When the client app may ask for Home (apps/app/src/api.ts, App.tsx): while somebody is in, and once to find out whether
// they are. Whatever the phone says of its signal, whichever timer comes round, nothing else is sent, and none is kept.

import { act } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { states } from "../../apps/app/src/content.ts";
import { signedOutHere } from "../../apps/app/src/lib/signed-out.ts";
import { net, pass } from "./app-home-network.ts";
import {
  api,
  booked,
  close,
  listsForgotten,
  locks,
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
  session().logOut();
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
    expect([shown(), atLogin()]).toEqual([null, true]);
    EVENTS[name]?.();
    await pass(25_000);
    expect(atLogin()).toBe(true);
    nothingSent(since);
    EVENTS[name]?.();
    await pass(15_000);
    nothingSent(since);
  });
});

describe.each(["taken", "lost", "failed", "refused", "denied", "unsent"] as const)(
  "log out pressed, and %s",
  (write) => {
    it("shows the login at once, and draws the next person’s Home alone", async () => {
      await open();
      [net.write, net.writeTakes] = [write, 5_000];
      session().logOut();
      await pass(0);
      expect([atLogin(), net.homesKept.size]).toEqual([true, 0]);
      seen.drawn = [];
      net.held.word = "Next";
      signIn();
      await pass(8_000);
      expect([shown(), signedOutHere()]).toEqual(["Next", false]);
      expect(seen.drawn).toEqual(["Next"]);
      const since = net.logOutsSent;
      EVENTS.online?.();
      await openAgainOffline();
      EVENTS.online?.();
      await pass(15_000);
      // Whoever is in is not logged out by what the last one owed.
      expect([shown(), net.logOutsSent - since]).toEqual(["Next", 0]);
    });

    it.each([0, 200, 1_500])("opens on the login with no signal, closed %i ms after", async (closed) => {
      await open();
      [net.write, net.writeTakes] = [write, 1_000];
      session().logOut();
      await pass(closed);
      await openAgainOffline();
      expect([atLogin(), seen.drawn, net.homesKept.size]).toEqual([true, [], 0]);
    });
  },
);

it("sends an owed log out until the API has heard it, then no more, and stays marked", async () => {
  await openedOwing();
  net.write = "failed";
  await open(20_000);
  const tried = net.logOutsSent;
  await pass(20_000);
  expect(net.logOutsSent).toBe(tried);
  net.write = "taken";
  EVENTS.online?.();
  await pass(500);
  expect([net.logOutsSent - tried, net.isIn, signedOutHere()]).toEqual([1, false, true]);
  EVENTS.online?.();
  close();
  await open(15_000);
  expect([net.logOutsSent - tried, atLogin()]).toEqual([1, true]);
});

it("goes in with a right code though another window, asleep, holds the lock", async () => {
  await openedOwing();
  await open();
  locks.asleep();
  signIn();
  await pass(19_000);
  expect(atLogin()).toBe(true);
  await pass(2_000);
  expect(shown()).toBe("Home");
});

it("ends the session of a code whose answer was lost", async () => {
  await open();
  session().logOut();
  await pass(500);
  net.code = "lost";
  signIn();
  await pass(500);
  expect([atLogin(), net.isIn]).toEqual([true, true]);
  close();
  await open(1_000);
  expect([atLogin(), seen.drawn, net.isIn]).toEqual([true, [], false]);
});

it("signs out and in on a phone that keeps no mark", async () => {
  const refuses = () => {
    throw new DOMException("not here", "SecurityError");
  };
  vi.stubGlobal("localStorage", { getItem: refuses, setItem: refuses, removeItem: refuses });
  await open();
  net.write = "failed";
  session().logOut();
  await pass(500);
  expect([atLogin(), net.logOutsSent]).toEqual([true, 1]);
  signIn();
  await pass(12_000);
  expect([shown(), net.logOutsSent]).toEqual(["Home", 1]);
});

it("opens on the login on a mark an earlier release left, and owes nothing", async () => {
  localStorage.setItem("mm-app-signed-out", "1");
  await open();
  await pass(12_000);
  expect([atLogin(), net.homesAsked, net.logOutsSent]).toEqual([true, 0, 0]);
});

it("sends no read of Home from the login, whatever comes, on a cookie still good", async () => {
  await open();
  timer = session().refresh;
  session().logOut();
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
  session().logOut();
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
    session().logOut();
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
      session().logOut();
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
  session().logOut();
  await pass(300);
  net.readsTake = [100];
  signIn();
  await pass(3_000);
  await theirsStays();
});

it("shows the login on the next person’s own session’s end", async () => {
  await open();
  session().logOut();
  await pass(300);
  signIn();
  await pass(500);
  net.isIn = false;
  session().refresh();
  await pass(500);
  expect([atLogin(), signedOutHere(), net.homesKept.size]).toEqual([true, true, 0]);
});

describe("two windows", () => {
  /** What a browser tells every other window as one of them writes the mark. */
  const told = says("storage");
  /** Both in; then Log out pressed in the first, with nothing said to the second. */
  async function signedOutInOne(write: typeof net.write = "taken", takes = 100) {
    await open();
    const first = session();
    await openBeside();
    [net.write, net.writeTakes] = [write, takes];
    first.logOut();
    await pass(300);
  }
  const heads = () => document.querySelectorAll("h1").length;
  const logins = () => document.querySelectorAll("#sign-in").length;

  it.each([
    { by: "the mark, as it changes", learns: told },
    { by: "coming to the front", learns: turnsTo("visible") },
    {
      by: "its next read of Home",
      learns: () => {
        session().refresh();
      },
    },
  ])("shows the login in the other by $by, and reads no Home there", async ({ learns }) => {
    await signedOutInOne("unsent");
    const since = net.homesAsked;
    learns();
    await pass(300);
    expect([heads(), logins()]).toEqual([0, 2]);
    nothingSent(since);
  });

  it.each([1_000, 30_000])(
    "opens on the login, the other’s Home on its way, both closed after %i ms",
    async (closed) => {
      await open();
      const first = session();
      await openBeside();
      net.readsTake = [2_000];
      session().refresh();
      await pass(100);
      [net.write, net.writeTakes] = ["unsent", 100];
      first.logOut();
      session().refresh();
      await pass(closed);
      await openAgainOffline();
      expect([atLogin(), seen.drawn]).toEqual([true, []]);
    },
  );

  it("opens anew on the next person’s Home in the one that slept meanwhile, with none of the last one’s lists", async () => {
    await signedOutInOne();
    net.held.word = "Next";
    signIn();
    await pass(1_000);
    const before = listsForgotten;
    EVENTS.shown?.();
    await pass(1_000);
    expect([...document.querySelectorAll("h1")].map((each) => each.textContent)).toEqual(["Next", "Next"]);
    expect(listsForgotten).toBe(before + 1);
  });

  it("keeps the next person in as a call of the last one’s in the other is answered that it is over", async () => {
    await open();
    const first = session();
    await openBeside();
    [net.isIn, net.readsTake] = [false, [3_000]];
    session().refresh();
    await pass(100);
    first.logOut();
    await pass(300);
    net.readsTake = [100];
    signIn();
    await pass(5_000);
    expect(signedOutHere()).toBe(false);
    await openAgainOffline();
    expect(shown()).toBe("Home");
  });

  it("opens the other’s login on the Home of the person who signed in in the first", async () => {
    await signedOutInOne();
    told();
    await pass(300);
    signIn();
    await pass(300);
    told();
    await pass(500);
    expect([heads(), logins()]).toEqual([2, 0]);
  });

  it("shows the login on the other’s error state", async () => {
    await open();
    const first = session();
    net.homesKept.clear();
    net.readsTake = [null];
    await openBeside();
    expect(document.body.textContent).toContain(states.error.title);
    first.logOut();
    told();
    await pass(300);
    expect(logins()).toBe(2);
  });
});
