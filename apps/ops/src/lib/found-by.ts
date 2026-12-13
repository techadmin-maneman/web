// What a search box over a list reads of someone, where the rows are all here already.

const GAPS = ["", " ", "-"];

/** A mobile number each way it is typed or pasted: after +91 or 0, its halves together, spaced or dashed. */
function writtenWays(mobile: string): readonly string[] {
  const [, first, last] = /^\+91(\d{5})(\d{5})$/.exec(mobile) ?? [];
  if (first === undefined || last === undefined) return [mobile];
  return GAPS.map((gap) => `${first}${gap}${last}`).flatMap((ten) => [
    `0${ten}`,
    ...GAPS.map((gap) => `+91${gap}${ten}`),
  ]);
}

/** Their name, and their number however it is written. */
export const foundBy = (name: string, mobile: string | null): string =>
  [name, ...(mobile === null ? [] : writtenWays(mobile))].join("\n");
