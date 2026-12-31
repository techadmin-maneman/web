// When the client app may ask for Home (apps/app/src/api.ts, App.tsx): while somebody is in, and once to find out whether
// they are. Whatever the phone says of its signal, whichever timer comes round, nothing else is sent, and none is kept.

import { act } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { states } from "../../apps/app/src/content.ts";
import { signedOutHere } from "../../apps/app/src/lib/signed-out.ts";
import { net, pass } from "./app-home-network.ts";
import {
  api,
  VISIT,
  booked,
  close,
  flick,
  listsForgotten,
  loads,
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
/** Named as in apps/app/src/lib/signed-out.ts. */
const ENTRY = "mm-app-signed-out";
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
  const before = net.logOutsSent;
  await open(20_000);
  const tried = net.logOutsSent;
  expect(tried - before).toBe(4);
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

it("logs out to the first page, and opens a marked phone with no copy left on it", async () => {
  await open();
  window.history.replaceState(null, "", "/profile");
  session().logOut();
  expect(window.location.pathname).toBe("/");
  close();
  await open();
  net.homesKept.set("/api/me", Response.json({}));
  close();
  await open();
  expect([atLogin(), net.homesKept.size]).toEqual([true, 0]);
});

it("keeps the next person in where the browser has no locks, and a log out is heard after their code", async () => {
  Reflect.defineProperty(navigator, "locks", { configurable: true, value: undefined });
  await open();
  net.writeTakes = 5_000;
  session().logOut();
  await pass(200);
  signIn();
  await pass(8_000);
  expect([shown(), signedOutHere()]).toEqual(["Home", false]);
});

it("sends the log out at the press, though an Undo is still on its way", async () => {
  await open();
  net.writeTakes = 5_000;
  const undone = api.putBack(() => api.api.removeFitCode(VISIT));
  await pass(100);
  session().logOut();
  await pass(300);
  expect([atLogin(), net.logOutsSent]).toEqual([true, 1]);
  await pass(6_000);
  await undone;
});

it("has a code wait for the one log out on its way, not for each tried since", async () => {
  await open();
  [net.write, net.writeTakes] = ["refused", 4_000];
  session().logOut();
  await pass(100);
  EVENTS.online?.();
  EVENTS.online?.();
  await pass(100);
  signIn();
  await pass(5_000);
  expect([shown(), net.logOutsSent]).toEqual(["Home", 1]);
});

it("opens for the person who signed in on a phone with no room left for the entry", async () => {
  localStorage.setItem(ENTRY, "1");
  await open();
  const isFull = () => {
    throw new DOMException("no room", "QuotaExceededError");
  };
  Object.assign(localStorage, { setItem: isFull });
  signIn();
  await pass(500);
  expect(shown()).toBe("Home");
  close();
  await open();
  expect(shown()).toBe("Home");
});

it("stops one log out’s tries at a sign in, though the same phone is signed out again", async () => {
  await open();
  net.write = "refused";
  session().logOut();
  await pass(500);
  signIn();
  await pass(400);
  expect([shown(), net.logOutsSent]).toEqual(["Home", 1]);
  session().logOut();
  await pass(20_000);
  expect(net.logOutsSent).toBe(5);
});

it("has nobody in once signed out, though the browser clears the mark", async () => {
  await open();
  expect(api.sessionNow()).not.toBeNull();
  session().logOut();
  localStorage.removeItem(ENTRY);
  expect(api.sessionNow()).toBeNull();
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

it.each(["this window", "another"])("sends a code once the log out on its way from %s has ended", async (from) => {
  await open();
  const first = session();
  if (from === "another") await openBeside();
  [net.write, net.writeTakes] = ["taken", 5_000];
  first.logOut();
  says("storage")();
  await pass(200);
  act(() => {
    [...document.querySelectorAll<HTMLElement>("#sign-in")].at(-1)?.click();
  });
  await pass(4_000);
  expect([shown(), signedOutHere()]).toEqual([null, true]);
  await pass(2_000);
  // Sent beside it, the code's session would be the one the log out ends.
  expect([shown(), net.isIn, signedOutHere()]).toEqual(["Home", true, false]);
});

it.each(["one window", "two"])("still owes the log out after a wrong code, in %s", async (windows) => {
  await openedOwing();
  net.write = "refused";
  await open(20_000);
  if (windows === "two") await openBeside(20_000);
  net.code = "wrong";
  signIn();
  await pass(500);
  expect([shown(), signedOutHere(), net.isIn]).toEqual([null, true, true]);
  net.write = "taken";
  const since = net.logOutsSent;
  EVENTS.online?.();
  await pass(15_000);
  expect([net.logOutsSent - since, net.isIn, signedOutHere()]).toEqual([1, false, true]);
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
  localStorage.setItem(ENTRY, "1");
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

it("waits for a sheet open over Home as the signal returns, then reads", async () => {
  await open();
  const { holdReads } = await import("@maneman/ui/useLoad");
  const letGo = holdReads();
  const since = net.homesAsked;
  EVENTS.offline?.();
  expect(session().offline).toBe(true);
  EVENTS.online?.();
  // What is typed in the sheet can be sent at once.
  expect(session().offline).toBe(false);
  await pass(20_000);
  expect(net.homesAsked).toBe(since);
  letGo();
  await pass(1_000);
  expect(net.homesAsked).toBe(since + 1);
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
  const since = net.homesAsked;
  session().refresh();
  await pass(500);
  expect([atLogin(), signedOutHere(), net.homesKept.size, net.homesAsked - since]).toEqual([true, true, 0, 1]);
});

it.each([
  { by: "a read of Home", meets: () => void session().reread() },
  { by: "the signal, back again", meets: says("online") },
  { by: "the switch “Help improve the app”", meets: flick },
])("says that the session ended, and keeps the page, as it is met by $by", async ({ meets }) => {
  await open();
  window.history.replaceState(null, "", "/profile");
  [net.isIn, net.write] = [false, "ended"];
  meets();
  await pass(1_000);
  expect([atLogin(), document.querySelector("[role=alert]")?.textContent]).toEqual([true, "ended"]);
  expect(window.location.pathname).toBe("/profile");
});

it("marks the phone as it opens on a session that is over", async () => {
  net.isIn = false;
  await open();
  expect([atLogin(), signedOutHere(), net.logOutsSent]).toEqual([true, true, 0]);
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
    const [since, before] = [net.homesAsked, loads];
    window.history.replaceState(null, "", "/profile");
    learns();
    await pass(300);
    // Loaded afresh, and once: not again as the same change is met in another way.
    told();
    turnsTo("visible")();
    await pass(300);
    expect([window.location.pathname, loads - before]).toEqual(["/", 1]);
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

  it("opens anew in the one that slept, though the last one had signed in on this phone too", async () => {
    await open();
    session().logOut();
    await pass(300);
    signIn();
    await pass(500);
    const first = session();
    await openBeside();
    first.logOut();
    await pass(300);
    net.held.word = "Next";
    signIn();
    await pass(1_000);
    EVENTS.shown?.();
    await pass(1_000);
    expect([...document.querySelectorAll("h1")].map((each) => each.textContent)).toEqual(["Next", "Next"]);
  });

  it("takes for old an answer that comes once the other has signed out", async () => {
    await open();
    const first = session();
    await openBeside();
    net.readsTake = [2_000];
    const asked = api.api.me();
    await pass(100);
    first.logOut();
    await pass(3_000);
    expect(await asked).toMatchObject({ ok: true, isOld: true });
  });

  it("does not open on an answer that comes once the other has signed out", async () => {
    await open();
    const first = session();
    net.readsTake = [2_000];
    await openBeside(200);
    first.logOut();
    await pass(4_000);
    expect([heads(), logins()]).toEqual([0, 2]);
  });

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

  it("keeps the next person in as a call the other sent once signed out is answered that it is over", async () => {
    await signedOutInOne();
    [net.write, net.writeTakes] = ["ended", 3_000];
    void booked();
    await pass(100);
    net.write = "taken";
    // The window that signs in looks as its code goes. A browser's other window hears nothing of that; here they share one.
    const look = vi.spyOn(window, "dispatchEvent").mockReturnValueOnce(true);
    act(() => {
      document.querySelector<HTMLElement>("#sign-in")?.click();
    });
    await pass(1_000);
    expect(look).toHaveBeenCalled();
    look.mockRestore();
    expect(signedOutHere()).toBe(false);
    await pass(4_000);
    expect(signedOutHere()).toBe(false);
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
