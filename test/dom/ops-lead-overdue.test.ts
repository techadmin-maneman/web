// A lead's service past due shows red only while someone may still act on it: never once the lead is lost.
import { describe, expect, it } from "vitest";
import { GAURAV, OWN_PATCH_LEADS } from "../../e2e/ops/fixtures/leads.ts";
import { isServiceOverdue } from "../../apps/ops/src/leads/LeadRows.tsx";

const TODAY = "2026-12-21";
const [due] = OWN_PATCH_LEADS;

describe("a service past due", () => {
  it("is late for an open lead with no visit booked", () => {
    expect(due).toBeDefined();
    if (due === undefined) return;
    expect(isServiceOverdue(due, TODAY)).toBe(true);
  });

  it("is not late once the lead is lost", () => {
    expect(GAURAV.lost).not.toBeNull();
    if (due === undefined) return;
    expect(isServiceOverdue({ ...due, lost: GAURAV.lost }, TODAY)).toBe(false);
  });
});
