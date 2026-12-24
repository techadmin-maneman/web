// The words of Settings · Calls · Kinds of call: the list, adding one, and a kind's own page.

import type { components } from "../api-schema.ts";

type Listed = components["schemas"]["CallKindList"]["kinds"][number];

const changes = (many: number): string => `${String(many)} ${many === 1 ? "change" : "changes"}`;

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
  /** A kind's draft in its head: "Draft, 3 changes", and "3 changes" on a phone. */
  draft: (many: number) => `Draft, ${changes(many)}`,
  changes: (many: number) => changes(many),
  reviews: (team: string) => `${team} reviews`,
  usedBy: (flows: readonly string[]) =>
    `Used by ${new Intl.ListFormat("en-GB", { type: "conjunction" }).format(flows)}`,
  says: "What it says",
  version: "Version",
  versions: { new: "New", now: "On calls now" },
  texts: { opening_en: "Opening line, English", opening_hi: "Opening line, Hindi", brief: "Brief" },
  notWritten: "Not written",
  latestTest: "Latest test call",
  notRung: "Nobody has rung this yet.",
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
