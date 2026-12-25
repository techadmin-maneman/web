// Calls placed nowhere, for a local run and the tests: every one is answered at once and comes to nothing said.

import type { CallingProvider } from "./index.ts";

export const createStubCalling = (): CallingProvider => ({
  name: "stub",
  place: ({ reference }) => Promise.resolve({ state: "placed", id: `stub-${reference}` }),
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
    }),
  newsOf: () => null,
});
