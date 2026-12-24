// The words of Settings · Calls · Kinds of call: the list, and adding one.

import type { components } from "../api-schema.ts";

type Listed = components["schemas"]["CallKindList"]["kinds"][number];

export const callKinds = {
  title: "Kinds of call",
  columns: { kind: "Kind", toDo: "To do" },
  teams: { growth: "Growth", care: "Care" } satisfies Record<Listed["team"], string>,
  status: { on: "On", notApproved: "Not approved", retired: "Retired" },
  /** The first thing a kind waits for. */
  toDo: {
    brief: "Write the brief",
    opening_en: "Write the English opening line",
    opening_hi: "Write the Hindi opening line",
    scorecard: "Add a line to the scorecard",
    model: "Choose a model",
    voice: "Choose a voice",
  } satisfies Record<Listed["missing"][number], string>,
  toApprove: "Draft to approve",
  add: "Add kind",
  name: "Name",
  team: "Reviewed by",
  copyFrom: "Copy from",
  nothing: "Nothing",
  errors: {
    name: "Name the kind.",
    twice: "There is a kind called that already.",
    length: "Give it a shorter name.",
    copy_from: "That kind is gone. Choose another.",
    not_permitted: "Another team has these kinds. Ask its manager.",
  },
};
