// The words of a message that name when it goes, in either language: "tomorrow", "today", "soon", "a few weeks on". At
// another time they would be untrue, so a flow is not published so (./flow-timing.ts), and a message late for them is
// not sent (../queues/send-content.ts).

export const TIMES_NAMED = ["tomorrow", "today", "soon", "since"] as const;
export type TimeNamed = (typeof TIMES_NAMED)[number];

/** Why a message would be untrue were it to go now, by the time its words might name; none for a time that holds. */
export type UntrueNow = Partial<Readonly<Record<TimeNamed, string>>>;

/** A time a text names, and the words it does so in, as they are written. */
export interface TimeSaid {
  readonly time: TimeNamed;
  readonly word: string;
}

/** Whole words alone: JavaScript's own word edge knows no Hindi. */
const whole = (words: string): RegExp => new RegExp(`(?<![\\p{L}\\p{M}])(?:${words})(?![\\p{L}\\p{M}])`, "iu");

const PATTERNS: Readonly<Record<TimeNamed, RegExp>> = {
  tomorrow: whole("tomorrow|कल"),
  today: whole("today|tonight|this (?:morning|afternoon|evening)|आज"),
  // "As soon as" and "जल्द से जल्द" promise no time.
  soon: whole("(?<!\\bas )soon|थोड़ी देर|जल्द(?! से)(?<!से जल्द)"),
  since: whole("(?:days|weeks|months) (?:on|later|ago)|yesterday|(?:दिन|हफ़्ते|हफ्ते|महीने) (?:बाद|पहले)"),
};

/** Every time a text names, each once. A detail put in as it goes, "{{3}}", names none: it is true whenever that is. */
export function timesNamed(text: string): TimeSaid[] {
  const read = text.normalize("NFC");
  return TIMES_NAMED.flatMap((time) => {
    const [word] = PATTERNS[time].exec(read) ?? [];
    return word === undefined ? [] : [{ time, word }];
  });
}

/** Why a text is not sent now: the first time it names that no longer holds; undefined where all do. */
export const untrueNow = (text: string, untrue: UntrueNow): string | undefined =>
  timesNamed(text).flatMap(({ time }) => untrue[time] ?? [])[0];
