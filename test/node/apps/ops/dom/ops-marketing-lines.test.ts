// "What each brought" as one list sorted by a column (apps/ops/src/marketing/lines.ts): a line with no figure in that
// column, nothing to divide, keeps its listed place beneath every line that has one, whichever way the list sorts.

import { describe, expect, it } from "vitest";
import { COLS, type Total } from "../../../../../apps/ops/src/marketing/figures.ts";
import { linesOf } from "../../../../../apps/ops/src/marketing/lines.ts";
import type { Figures, MarketingRow } from "../../../../../apps/ops/src/marketing/marketing-api.ts";

const figures = (spend: number, leads: number) =>
  ({ spend, views: 0, clicks: 0, visitors: 0, leads, booked: 0, done: 0, fits: 0 }) as Figures;

const campaign = (id: string, spend: number, leads: number): MarketingRow => ({
  id,
  kind: "campaign",
  name: id,
  group: null,
  now: figures(spend, leads),
  before: figures(0, 0),
  rows: [],
});

const meta = {
  id: "meta_ads",
  kind: "channel",
  name: "Meta Ads",
  group: null,
  now: figures(0, 0),
  before: figures(0, 0),
  rows: [
    campaign("campaign:a", 100, 0),
    campaign("campaign:b", 500, 1),
    campaign("campaign:c", 0, 0),
    campaign("campaign:d", 200, 1),
    campaign("campaign:e", 300, 0),
  ],
} as MarketingRow;

const total = (id: Total["id"]): Total => ({ id, now: figures(0, 0), before: figures(0, 0) });

const sortedBy = (down: boolean) =>
  linesOf(
    { channels: [meta], money: false, totals: { ads: total("ads"), listed: total("listed"), all: total("all") } },
    { view: "cost", level: "campaign", open: [], by: { id: "cost_lead", down }, cols: COLS },
  ).top.map((line) => line.path);

describe("the Marketing page's list sorted by a column", () => {
  it("keeps the lines with no figure last, in the order listed, sorted either way", () => {
    const blank = ["meta_ads>campaign:a", "meta_ads>campaign:c", "meta_ads>campaign:e"];
    expect(sortedBy(true).slice(2)).toEqual(blank);
    expect(sortedBy(false).slice(2)).toEqual(blank);
    expect(new Set([...sortedBy(true).slice(0, 2), ...sortedBy(false).slice(0, 2)])).toEqual(
      new Set(["meta_ads>campaign:b", "meta_ads>campaign:d"]),
    );
  });
});
