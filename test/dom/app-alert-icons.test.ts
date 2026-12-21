// Each alert's icon in the client's inbox (apps/app/src/alerts/alert-icons.ts), held to its words
// (apps/app/src/content/alerts.ts): every kind that opens Payments shows the receipt, never the bell.

import { CLIENT_ICONS } from "@maneman/brand/icons";
import { describe, expect, it } from "vitest";
import { alertIcon } from "../../apps/app/src/alerts/alert-icons.ts";
import { ALERTS } from "../../apps/app/src/content/alerts.ts";

describe("an alert's icon", () => {
  it("is the receipt for every kind that opens Payments", () => {
    const toPayments = Object.keys(ALERTS).filter((kind) => ALERTS[kind]?.page === "/profile/payments");
    expect(toPayments.length).toBeGreaterThan(0);
    expect(toPayments.filter((kind) => alertIcon(kind as never) !== CLIENT_ICONS.receipt)).toEqual([]);
  });
});
