// The library page's upload box, empty and with a file given to it (./ticks.tsx).

import { Field } from "../Field.tsx";
import { FilePick } from "../FilePick.tsx";
import { Given, named, nothing, over, reached, shown, type Sample } from "./sample.tsx";
import { FIELDS, STATES } from "./words.ts";

type FileState = Partial<Pick<React.ComponentProps<typeof FilePick>, "disabled" | "reading">>;

/** A report to choose, as Spend's import asks for one. */
const upload = (more: FileState = {}, error?: string) => (
  <Field label={FIELDS.report} error={error}>
    {(control) => <FilePick {...control} {...more} accept=".csv,text/csv" onFile={nothing} />}
  </Field>
);

const report = new File(["Day,Campaign,Cost\n".repeat(2600)], FIELDS.reportName);
const longReport = new File(["Day,Campaign,Cost\n".repeat(90000)], FIELDS.reportLongName);

const uploaded = (file: File, more?: FileState, error?: string) => () => (
  <Given file={file}>{upload(more, error)}</Given>
);

export const files: readonly Sample[] = [
  ...shown(
    "FilePick",
    [
      [STATES.rest, () => upload()],
      over(() => upload()),
      reached(() => upload()),
      [STATES.off, () => upload({ disabled: true })],
      [STATES.chosen, uploaded(report)],
      ...named(STATES.chosen, [over(uploaded(report)), reached(uploaded(report))]),
      [STATES.busy, uploaded(report, { reading: true, disabled: true })],
      [STATES.wrong, uploaded(report, {}, FIELDS.notReport)],
      [STATES.long, uploaded(longReport)],
    ],
    ["card"],
  ),
];
