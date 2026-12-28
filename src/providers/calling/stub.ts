// Calls placed nowhere, for a local run and the tests: every one is answered at once and comes to nothing said.

import type { CallingProvider } from "./index.ts";

export const createStubCalling = (): CallingProvider => ({
  name: "stub",
  kindsReady: () => Promise.resolve(null),
  hearsStop: () => Promise.resolve({ state: "yes" }),
  place: ({ reference }) => Promise.resolve({ state: "placed", id: `stub-${reference}`, kindVersion: null }),
  placeTry: ({ reference }) => Promise.resolve({ state: "placed", id: `stub-${reference}` }),
  find: () => Promise.resolve([]),
  heard: () => Promise.resolve({ calls: [], unread: 0, hasMore: false }),
  stop: () => Promise.resolve(false),
  read: (id) =>
    Promise.resolve({
      state: "ended",
      reference: id.replace(/^stub-/, ""),
      result: "no_answer",
      seconds: 0,
      transcript: [],
      note: null,
      answers: {},
      scored: { lines: {}, broken: [] },
    }),
  newsOf: () => null,
});
