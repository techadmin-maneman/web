// The four hair systems as the product guide compares them (6 October 2026, docs/decisions/0215-the-range-as-a-table.md):
// what each is made for, its base, its hairline and how it breathes, by its package's code. The site's range table and
// the app's compare screen both read them, so a client meets the same facts in both
// (docs/decisions/0361-prices-after-the-consultation.md).

export interface RangeFacts {
  readonly madeFor: string;
  readonly base: string;
  readonly hairline: string;
  readonly breathes: string;
}

/** In the range's order; a package ops add in the console has none until its facts are written here. */
export const RANGE = [
  {
    code: "mane_man_essential",
    facts: { madeFor: "Everyday wear", base: "Fine mono", hairline: "Good", breathes: "Moderate" },
  },
  {
    code: "mane_man_active",
    facts: { madeFor: "The gym and sport", base: "French lace", hairline: "Very good", breathes: "Highest" },
  },
  {
    code: "mane_man_natural",
    facts: { madeFor: "A visible parting", base: "Silk over lace", hairline: "Very good", breathes: "Moderate" },
  },
  {
    code: "mane_man_celebrity",
    facts: { madeFor: "A close look", base: "Thin skin", hairline: "Best", breathes: "Low" },
  },
] as const satisfies readonly { readonly code: string; readonly facts: RangeFacts }[];

/** A package's facts by its code; null for one the range does not have. */
export const rangeFactsOf = (code: string): RangeFacts | null =>
  RANGE.find((each) => each.code === code)?.facts ?? null;
