// Which Home the client app draws and keeps (apps/app/src/App.tsx, apps/app/src/api.ts), through its real service worker
// (apps/app/sw/sw.ts) and the real usage switch, on networks that answer late, out of order, half way or not at all:
// none of a person signed out, none from before what the client last did, and always the one that came fresh.

import { act } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { net, pass, randomOf, startWorker } from "./app-home-network.ts";
import {
  seen,
  api,
  VISIT,
  shown,
  session,
  look,
  press,
  booked,
  flick,
  open,
  close,
  openAgainOffline,
  signIn,
} from "./app-home-page.ts";

// ---- Signed out ---------------------------------------------------------------

it.each([
  { still: "not answered", takes: 2_000, saves: 0 },
  { still: "half way", takes: { body: 2_000 }, saves: 0 },
  { still: "being saved", takes: 100, saves: 2_000 },
])("keeps no Home of a person who signed out while one was $still", async ({ takes, saves }) => {
  await open();
  net.readsTake = [takes];
  net.phone.saves = () => saves;
  look();
  await pass(200);
  void session().logOut();
  await pass(5_000);
  expect(net.homesKept.size).toBe(0);
  await openAgainOffline();
  expect(seen.drawn).toEqual([]);
});

it.each([
  { phoneIs: "empties what it keeps", isShut: false },
  { phoneIs: "will not", isShut: true },
])(
  "draws no Home of a person whose app was closed before the log out was answered, where the phone $phoneIs",
  async ({ isShut }) => {
    await open();
    net.writeTakes = 5_000;
    void session().logOut();
    await pass(200);
    // A timer's read, before the API has logged them out.
    look();
    await pass(500);
    net.phone.isShut = isShut;
    await openAgainOffline();
    expect(seen.drawn).toEqual([]);
    // The log out reaches the API all the same.
    await pass(6_000);
    net.phone.isShut = false;
    await openAgainOffline();
    expect([seen.drawn, net.homesKept.size]).toEqual([[], 0]);
  },
);

describe.each([{ was: "lost" }, { was: "failed" }, { was: "unsent" }] as const)(
  "after a log out whose answer was $was, the app closed",
  ({ was }) => {
    beforeEach(async () => {
      await open();
      [net.write, net.readsTake] = [was, [null]];
      void session().logOut();
      await pass(500);
    });

    it("draws no Home with no signal, and keeps none", async () => {
      await openAgainOffline();
      expect([seen.drawn, net.homesKept.size]).toEqual([[], 0]);
      expect(document.querySelector("#sign-in")).not.toBeNull();
    });

    it("ends the session at the next opening with a signal, and shows the login", async () => {
      await openAgainOffline();
      close();
      [net.readsTake, net.write] = [[100], "taken"];
      await open(1_000);
      expect([seen.drawn, net.homesKept.size, net.isIn]).toEqual([[], 0, false]);
      expect(document.querySelector("#sign-in")).not.toBeNull();
    });

    it("neither reads nor keeps their Home on that login as the signal returns, and draws the next person’s alone", async () => {
      await openAgainOffline();
      [net.readsTake, net.write] = [[100], "taken"];
      act(() => {
        window.dispatchEvent(new Event("online"));
      });
      await pass(5_000);
      expect(net.homesKept.size).toBe(0);
      net.held.word = "Next";
      net.readsTake = [5_000];
      signIn();
      await pass(12_000);
      expect(seen.drawn).toEqual(["Next"]);
    });
  },
);

it.each([{ then: "taken" }, { then: "unsent" }] as const)(
  "neither reads nor keeps a Home as the signal returns while a log out still owed is on its way, then $then",
  async ({ then }) => {
    await open();
    [net.write, net.readsTake] = ["unsent", [null]];
    void session().logOut();
    await pass(500);
    close();
    [net.readsTake, net.write, net.writeTakes] = [[null, 100], then, 5_000];
    await open();
    act(() => {
      window.dispatchEvent(new Event("online"));
    });
    // Its first try finds no network, and those after it would come once the login is shown.
    await pass(20_000);
    expect([net.readsTake.length, net.homesKept.size]).toEqual([2, 0]);
    expect(document.querySelector("#sign-in")).not.toBeNull();
  },
);

it("empties whatever the phone holds as the next person signs in", async () => {
  await open();
  void session().logOut();
  await pass(500);
  net.homesKept.set("/api/me", Response.json({}));
  signIn();
  expect(net.homesKept.size).toBe(0);
});

it.each([
  { signal: "comes back", reads: [5_000, 100], isMarked: false },
  { signal: "stays weak", reads: [5_000], isMarked: true },
])(
  "leaves Log out to be pressed again after its answer was lost, where the signal $signal",
  async ({ reads, isMarked }) => {
    await open();
    [net.write, net.readsTake] = ["unsent", reads];
    void session().logOut();
    for (let gone = 0; gone < 30; gone += 1) {
      await pass(900);
      expect([shown(), session().offline]).toEqual(["Home", false]);
    }
    await openAgainOffline();
    expect(shown()).toBe(isMarked ? null : "Home");
  },
);

it("shows the login once Home says a log out went through whose answer was lost", async () => {
  await open();
  net.write = "lost";
  void session().logOut();
  await pass(500);
  expect(shown()).toBeNull();
});

it("opens on Home for a person whose log out never reached the API, once Home has come since", async () => {
  await open();
  [net.write, net.readsTake] = ["unsent", [null]];
  void session().logOut();
  await pass(500);
  net.readsTake = [100];
  act(() => {
    window.dispatchEvent(new Event("online"));
  });
  await pass(500);
  await openAgainOffline();
  expect(shown()).toBe("Home");
});

it.each([
  { closed: "after", waits: 1_500 },
  { closed: "before", waits: 300 },
])("draws no Home after a second log out, the first’s answer lost, closed $closed its answer", async ({ waits }) => {
  await open();
  [net.write, net.readsTake, net.writeTakes] = ["unsent", [600, 100], 100];
  void session().logOut();
  await pass(200);
  [net.write, net.writeTakes] = ["taken", 1_000];
  void session().logOut();
  // The Home read for the first comes fresh while the second is out.
  await pass(waits + 400);
  await openAgainOffline();
  expect([seen.drawn, net.homesKept.size]).toEqual([[], 0]);
  expect(document.querySelector("#sign-in")).not.toBeNull();
});

it("opens on Home for a person signed in again, the app closed before it was drawn", async () => {
  await open();
  void session().logOut();
  await pass(500);
  net.readsTake = [1_000];
  signIn();
  await pass(200);
  close();
  await pass(1_500);
  await openAgainOffline();
  expect(shown()).toBe("Home");
});

it("goes on trying after a press whose own read found no network, though an older read has come", async () => {
  await open();
  close();
  net.readsTake = [null, 2_000, null, 100];
  await open(200);
  expect(session().offline).toBe(true);
  net.writeTakes = 300;
  void press();
  await pass(9_000);
  expect([shown(), session().offline]).toEqual(["Home+", false]);
});

it("answers a press at once on a phone slow to empty what it keeps, and keeps the Home read after it", async () => {
  await open();
  net.phone.empties = () => 1_000;
  let isAnswered = false;
  void press().then(() => (isAnswered = true));
  await pass(500);
  expect(isAnswered).toBe(true);
  await pass(2_000);
  expect(shown()).toBe("Home+");
  await openAgainOffline();
  expect(shown()).toBe("Home+");
});

it("keeps Home where the log out was refused", async () => {
  await open();
  net.write = "refused";
  void session().logOut();
  await pass(500);
  expect(shown()).toBe("Home");
  await openAgainOffline();
  expect(shown()).toBe("Home");
});

it("keeps no Home of a session ended elsewhere, met while one was on its way", async () => {
  await open();
  net.readsTake = [2_000];
  look();
  net.write = "ended";
  void press();
  await pass(3_000);
  expect([shown(), net.homesKept.size]).toEqual([null, 0]);
  await openAgainOffline();
  expect(seen.drawn).toEqual([]);
});

it("draws nothing the last person’s session asked for in the next one’s", async () => {
  await open();
  net.readsTake = [8_000, 100];
  look();
  await pass(100);
  void session().logOut();
  await pass(300);
  expect(shown()).toBeNull();
  net.held.word = "Next";
  seen.drawn = [];
  signIn();
  await pass(12_000);
  expect(seen.drawn).toEqual(["Next"]);
  await openAgainOffline();
  expect(seen.drawn).toEqual(["Next"]);
});

// ---- A fresh answer is drawn --------------------------------------------------

it.each([
  { phoneIs: "has no room", be: () => (net.phone.isFull = true) },
  { phoneIs: "takes ten seconds to save", be: () => (net.phone.saves = () => 10_000) },
  { phoneIs: "will open no cache", be: () => (net.phone.isShut = true) },
])("draws a press at once on a phone that $phoneIs", async ({ be }) => {
  await open();
  be();
  void press();
  await pass(500);
  expect([shown(), seen.cutOff]).toEqual(["Home+", false]);
});

it("draws a press, and “off”, though a read before them has stalled half way", async () => {
  await open();
  net.readsTake = [{ body: 55_000 }, 100];
  look();
  await pass(500);
  void press();
  await pass(500);
  expect([shown(), session().offline]).toEqual(["Home+", false]);
  flick();
  await pass(500);
  expect([shown(), session().offline, session().me.person_key, seen.isMeasured]).toEqual([
    ...["Home++", false],
    ...[null, false],
  ]);
  // The stalled one comes last, and is neither drawn nor kept.
  await pass(60_000);
  expect(seen.drawn).toEqual(["Home", "Home+", "Home++"]);
  await openAgainOffline();
  expect([shown(), seen.isMeasured]).toEqual(["Home++", false]);
});

it("opens again on a good network after a first read that stalled half way, with nothing kept", async () => {
  net.readsTake = [{ body: 55_000 }, 100];
  await open(5_000);
  expect(shown()).toBeNull();
  close();
  await open();
  expect(shown()).toBe("Home");
});

it("draws each of two presses where every answer takes five seconds, and says nothing of the connection", async () => {
  await open();
  net.readsTake = [5_000];
  void press();
  await pass(5_500);
  expect([shown(), seen.cutOff]).toEqual(["Home+", false]);
  void press();
  await pass(1_000);
  void press();
  await pass(5_500);
  expect([shown(), seen.cutOff]).toEqual(["Home+++", false]);
});

it("opens on a phone with no room, and nothing kept", async () => {
  net.phone.isFull = true;
  await open();
  expect([shown(), seen.cutOff]).toEqual(["Home", false]);
});

it("opens on the kept Home where every answer takes five seconds, and then draws the newer one", async () => {
  await open();
  close();
  net.held.word = "Since";
  net.readsTake = [5_000];
  await open(3_200);
  expect([shown(), session().offline]).toEqual(["Home", true]);
  await pass(8_000);
  expect(shown()).toBe("Since");
});

it("gives the kept Home where its own answer stalls half way", async () => {
  await open();
  close();
  net.held.word = "Since";
  net.readsTake = [{ body: 5_000 }];
  await open(3_200);
  expect([shown(), session().offline]).toEqual(["Home", true]);
});

it.each([{ breaks: "said" }, { breaks: "unsaid" }] as const)(
  "neither draws nor keeps an answer that broke off half way, $breaks",
  async ({ breaks }) => {
    await open();
    net.readsTake = [{ body: 500, breaks }];
    look();
    await pass(1_000);
    expect([shown(), session().offline]).toEqual(["Home", true]);
    await openAgainOffline();
    expect(shown()).toBe("Home");
  },
);

// ---- Nothing done is undone ---------------------------------------------------

it("draws no answer asked for before a press, though it comes after the press’s own", async () => {
  await open();
  net.readsTake = [2_500, 100];
  look();
  void press();
  await pass(6_000);
  expect(seen.drawn).toEqual(["Home", "Home+"]);
  await openAgainOffline();
  expect(seen.drawn).toEqual(["Home+"]);
});

it("says there is no connection after a press where Home cannot be read, and draws the press once it can", async () => {
  await open();
  net.readsTake = [null];
  void press();
  await pass(500);
  expect([shown(), session().offline]).toEqual(["Home", true]);
  net.readsTake = [100];
  act(() => {
    window.dispatchEvent(new Event("online"));
  });
  await pass(500);
  expect([shown(), session().offline]).toEqual(["Home+", false]);
});

it("opens on no Home from before a press, where Home was not read since", async () => {
  await open();
  net.readsTake = [null];
  void press();
  await pass(500);
  await openAgainOffline();
  expect(seen.drawn).toEqual([]);
});

it("opens on a booking closed on its last step, which Home under it did not draw", async () => {
  await open();
  void booked();
  await pass(500);
  expect(shown()).toBe("Home");
  await openAgainOffline();
  expect(seen.drawn).toEqual(["Home+"]);
});

it("draws a press as soon as the signal is back, though its own read of Home has stalled", async () => {
  await open();
  net.readsTake = [{ body: 60_000 }, 100];
  void press();
  await pass(2_000);
  act(() => {
    window.dispatchEvent(new Event("online"));
  });
  await pass(500);
  expect([shown(), session().offline]).toEqual(["Home+", false]);
});

it("draws a fresh answer over a kept copy given to a later read", async () => {
  await open();
  net.held.word = "Since";
  net.readsTake = [2_000, null];
  look();
  net.write = "refused";
  void api.api.removeFitCode(VISIT);
  await pass(300);
  look();
  await pass(300);
  expect([shown(), session().offline]).toEqual(["Home", true]);
  await pass(2_000);
  expect([shown(), session().offline]).toEqual(["Since", false]);
});

it("keeps the later of two reads, though the earlier one comes last", async () => {
  await open();
  net.readsTake = [2_500, 100];
  look();
  await pass(100);
  net.held.word = "Paid";
  look();
  await pass(4_000);
  expect(seen.drawn).toEqual(["Home", "Paid"]);
  net.readsTake = [null];
  look();
  await pass(500);
  expect(seen.drawn).toEqual(["Home", "Paid"]);
});

it("opens for the next person though a press of the last one’s is answered meanwhile", async () => {
  await open();
  net.writeTakes = 3_000;
  void press();
  await pass(100);
  net.writeTakes = 100;
  void session().logOut();
  await pass(500);
  net.readsTake = [2_800];
  signIn();
  await pass(9_000);
  expect(shown()).toBe("Home+");
});

it("ends a session ended elsewhere on the next read, though every answer comes late", async () => {
  await open();
  net.isIn = false;
  net.readsTake = [4_000];
  look();
  await pass(5_000);
  look();
  await pass(4_500);
  expect([shown(), net.homesKept.size]).toEqual([null, 0]);
  await openAgainOffline();
  expect(seen.drawn).toEqual([]);
});

it.each([{ write: "refused" }, { write: "lost" }] as const)(
  "still opens on Home after a press that was $write",
  async ({ write: answer }) => {
    await open();
    [net.readsTake, net.write] = [[null], answer];
    void press();
    await pass(500);
    await openAgainOffline();
    expect(shown()).toBe("Home");
  },
);

it.each([
  { when: "once it was taken", takes: 100 },
  { when: "before it was answered", takes: 5_000 },
])("measures nothing after “off”, the app closed $when and opened with no signal", async ({ takes }) => {
  await open();
  expect(seen.isMeasured).toBe(true);
  net.writeTakes = takes;
  flick();
  // Read by a timer too, before the API has the choice.
  look();
  await pass(100);
  net.readsTake = [null];
  await pass(300);
  expect(seen.isMeasured).toBe(false);
  await openAgainOffline();
  expect(seen.isMeasured).toBe(false);
});

it("never measures again from a Home read before “off”", async () => {
  await open();
  net.readsTake = [1_000, 5_000];
  net.writeTakes = 500;
  look();
  flick();
  for (let gone = 0; gone < 8_000; gone += 500) {
    await pass(500);
    expect(seen.isMeasured).toBe(false);
  }
  expect([shown(), session().me.person_key]).toEqual(["Home+", null]);
});

it("reads and keeps Home again after an “off” that was refused", async () => {
  await open();
  [net.held.word, net.write] = ["Since", "refused"];
  flick();
  await pass(500);
  expect([shown(), seen.isMeasured]).toEqual(["Since", true]);
  await openAgainOffline();
  expect(shown()).toBe("Since");
});

it("opens at once on a Home kept by a clock that ran fast, and on the newer one after it", async () => {
  const now = Date.now();
  vi.setSystemTime(now + 2 * DAY);
  await open();
  close();
  vi.setSystemTime(now + 60_000);
  net.held.word = "Since";
  await open();
  expect(shown()).toBe("Since");
  await openAgainOffline();
  expect(shown()).toBe("Since");
});

// ---- Every write, by its name ----

const WRITES: readonly { name: string; says: 200 | 204; write: () => unknown }[] = [
  { name: "a note", says: 200, write: () => api.api.note(VISIT, "Ring twice") },
  { name: "a cancel", says: 200, write: () => api.api.cancel(VISIT, "free") },
  { name: "a proposed move", says: 200, write: () => api.api.acceptProposedMove(VISIT) },
  { name: "a fit sent back", says: 200, write: () => api.api.fitNotThisOne(VISIT) },
  { name: "a code put on", says: 200, write: () => api.api.enterFitCode(VISIT, "TEN") },
  { name: "a code taken off", says: 204, write: () => api.api.removeFitCode(VISIT) },
  { name: "a sign-off", says: 200, write: () => api.api.signOff(VISIT, {} as never) },
  { name: "an add-on agreed", says: 204, write: () => api.api.agreeToAddOn(VISIT, "dye", 100) },
  { name: "an own patch", says: 204, write: () => api.api.acceptOwnPatch({} as never, null) },
  { name: "hair answers", says: 204, write: () => api.api.answerHairQuestions({} as never) },
  { name: "an address", says: 200, write: () => api.api.saveAddress({} as never) },
  { name: "measurement on", says: 204, write: () => api.api.measureUsage(true) },
  { name: "the inbox opened", says: 204, write: () => api.api.readAlerts() },
];

it.each(WRITES)(
  "opens with no signal on the Home $name left, though the page never read it again",
  async ({ says, write }) => {
    await open();
    net.says = says;
    void write();
    await pass(1_000);
    expect(shown()).toBe("Home");
    await openAgainOffline();
    expect(shown()).toBe("Home+");
  },
);

it.each([{ reads: [2_000, 100] }, { reads: [100, 2_000] }])(
  "draws the page’s own read after a press, whichever of it and the phone’s comes first: $reads",
  async ({ reads }) => {
    await open();
    net.readsTake = [...reads, 100];
    void press();
    await pass(3_000);
    expect(shown()).toBe("Home+");
  },
);

it("keeps the next person’s Home on a phone slow to empty the last one’s", async () => {
  net.isIn = false;
  await open();
  net.phone.empties = () => 300;
  net.held.word = "Next";
  signIn();
  await pass(1_000);
  await openAgainOffline();
  expect(shown()).toBe("Next");
});

it("keeps no Home for another press while “off” is on its way", async () => {
  await open();
  net.writeTakes = 10_000;
  flick();
  net.writeTakes = 100;
  void booked();
  await pass(2_000);
  expect(net.homesKept.size).toBe(0);
});

// ---- Any order ----------------------------------------------------------------

const DAY = 24 * 60 * 60_000;

/** Forty things that happen to an open app, in an order of the seed's, then a network that answers and room to keep it. */
async function live(seed: number): Promise<void> {
  const random = randomOf(seed);
  const pick = <T>(from: readonly T[]): T => from[Math.floor(random() * from.length)] as T;
  net.phone.saves = () => pick([0, 0, 200, 1_000]);
  net.phone.opens = () => pick([0, 0, 50]);
  net.phone.empties = () => pick([0, 0, 50, 300]);
  const names: string[] = [];
  const at = () => `seed ${String(seed)}: ${names.join(" ")}`;
  /** Each Home drawn is as new as the last, and none is from before the last write the page was told of. */
  const checked = (from: number, bar: number) => {
    const lengths = seen.drawn.map((name) => name.length);
    expect(lengths, `${at()}: went back`).toEqual(lengths.toSorted((a, b) => a - b));
    expect(Math.min(...lengths.slice(from), Infinity), `${at()}: from before a press`).toBeGreaterThanOrEqual(bar);
    if (net.told === net.held.word.length && !net.held.measured)
      expect(seen.isMeasured, `${at()}: measured`).toBe(false);
  };
  const steps: Readonly<Record<string, () => unknown>> = {
    timer: look,
    press: () => void press(),
    booked: () => void booked(),
    switch: flick,
    clock: () => vi.setSystemTime(Date.now() + pick([-2 * DAY, -7_200_000, -60_000, 60_000, 7_200_000, 2 * DAY])),
    network: () => {
      net.readsTake = pick([
        ...[[100], [1_000], [5_000], [5_000, 100], [null], [{ body: 5_000 }], [{ body: 20_000 }, 100]],
        ...[[{ body: 500, breaks: "said" as const }], [{ body: 5_000, breaks: "unsaid" as const }, 100]],
      ]);
      net.writeTakes = pick([100, 1_000]);
    },
    room: () => {
      net.phone.isFull = !net.phone.isFull;
    },
    emptied: () => {
      net.homesKept = new Map();
    },
    stopped: async () => {
      if (net.waiting === 0) net.worker = await startWorker();
    },
    reopened: async () => {
      if (net.writesOut > 0 || net.emptying > 0) return;
      close();
      await open(3_500);
      checked(0, net.told);
      // With nothing kept and no network there is no Home to open on.
      if (seen.session !== null) return;
      close();
      net.readsTake = [100];
      await open(3_500);
      expect(seen.session, `${at()}: does not open`).not.toBeNull();
    },
    signedOut: async () => {
      if (net.writesOut > 0) return;
      net.readsTake = pick([[null], [2_000], [{ body: 2_000 }]]);
      look();
      net.write = pick(["taken", "taken", "lost", "failed", "unsent"]);
      void session().logOut();
      // Another read as it is sent, and the app closed before its answer or after it.
      await pass(pick([0, 100]));
      if (net.isIn) look();
      await pass(pick([0, net.writeTakes + 300]));
      net.write = "taken";
      await openAgainOffline();
      await pass(3_000);
      expect(seen.drawn, `${at()}: a Home from before the sign out`).toEqual([]);
      expect(net.homesKept.size, `${at()}: kept after the sign out`).toBe(0);
      // Opened with a signal, it ends the session if it stands still, and then the client signs in again.
      close();
      [net.readsTake, net.write] = [[100], "taken"];
      await open(0);
      act(() => {
        window.dispatchEvent(new Event("online"));
      });
      await pass(3_500);
      expect([seen.drawn, net.isIn, net.homesKept.size], `${at()}: still in`).toEqual([[], false, 0]);
      signIn();
      await pass(3_500);
      expect(seen.session, `${at()}: does not open`).not.toBeNull();
    },
    wait: () => pass(pick([200, 1_000, 4_000])),
  };
  for (let step = 0; step < 40; step += 1) {
    const name = pick(Object.keys(steps));
    names.push(name);
    const [from, bar, was] = [seen.drawn.length, net.told, net.page];
    await steps[name]?.();
    await pass(pick([0, 100, 500]));
    checked(net.page === was ? from : 0, bar);
  }
  [net.readsTake, net.writeTakes, net.phone.isFull] = [[100], 100, false];
  await pass(6_000);
  look();
  await pass(1_500);
  expect([shown(), session().offline, session().me.usage_measured], `${at()}: then a network`).toEqual([
    ...[net.held.word, false],
    net.held.measured,
  ]);
  await openAgainOffline();
  expect(shown(), `${at()}: kept`).toBe(net.held.word);
}

it.each(Array.from({ length: 60 }, (_, at) => at + 1))(
  "draws what the API holds and never goes back, whatever the clock, the network and the phone do: order %i",
  { timeout: 60_000 },
  async (seed) => {
    await open();
    await live(seed);
  },
);
