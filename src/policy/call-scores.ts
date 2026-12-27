// How a call's score is reached (docs/decisions/0453-kinds-of-call.md): each line of its kind's scorecard answered, the
// points given out of those possible, to 100. Every line counts the same.

/** How a line of the scorecard may be answered. `not_known` is what the call cannot show, and is left out. */
export const LINE_ANSWERS = ["yes", "partly", "no", "not_known"] as const;
export type LineAnswer = (typeof LINE_ANSWERS)[number];

const POINTS = { yes: 2, partly: 1, no: 0 } as const;

/** A call's score to 100; null where no line could be answered. A rule it broke makes it 0, whatever else it did well. */
export function scoreOf(answers: readonly LineAnswer[], hasBrokenARule: boolean): number | null {
  if (hasBrokenARule) return 0;
  const known = answers.filter((answer) => answer !== "not_known");
  if (known.length === 0) return null;
  const given = known.reduce((sum, answer) => sum + POINTS[answer], 0);
  // Multiplied first, so that a half is a half: 23 of 40 is 58.
  return Math.round((100 * given) / (known.length * POINTS.yes));
}

/** The points a line gained from one call to another, or lost; 0 where either call could not show it. */
export const movedBy = (was: LineAnswer, is: LineAnswer): number =>
  was === "not_known" || is === "not_known" ? 0 : POINTS[is] - POINTS[was];

/** Whether a score is low for its kind. A call not scored is not low. */
export const isLow = (score: number | null, lowBelow: number): boolean => score !== null && score < lowBelow;
