// The box that finds what starts a flow: every start under its group's name, with the flows that have it already.

import { classes } from "@maneman/ui/classes";
import type { FieldControl } from "@maneman/ui/Field";
import { SearchMenu, type SearchGroup } from "@maneman/ui/SearchMenu";
import type { StartEvent } from "@rules/policy/flow-starts.ts";
import { useId } from "react";
import { startWords as copy } from "../content/flow-making.ts";
import styles from "./find-start.module.css";
import type { FlowSummary } from "./flows-api.ts";
import row from "./step-drawer.module.css";
import { START_GROUPS, startedBy, startName } from "./starts.ts";

/** What the box holds, and the start chosen from it: none while one is being typed. */
export interface StartDraft {
  readonly text: string;
  readonly event: StartEvent | null;
}

export const NO_START: StartDraft = { text: "", event: null };
export const startChosen = (event: StartEvent): StartDraft => ({ text: startName(event), event });

const GROUPS = Object.keys(START_GROUPS) as (keyof typeof START_GROUPS)[];

function haveIt(flows: readonly FlowSummary[], event: StartEvent): string | undefined {
  const [first, ...others] = startedBy(flows, event);
  return others.length === 0 ? first?.name : copy.flows(others.length + 1);
}

interface Props {
  readonly control: FieldControl;
  readonly draft: StartDraft;
  readonly onDraft: (next: StartDraft) => void;
  readonly flows: readonly FlowSummary[];
  /** The starts the flow has already, which are not offered again. */
  readonly taken?: readonly StartEvent[];
  /** Changed where it reads, not in a form. */
  readonly inRow?: boolean;
}

export function FindStart({ control, draft, onDraft, flows, taken = [], inRow = false }: Props) {
  const sought = draft.text.trim().toLowerCase();
  const groups: SearchGroup[] = GROUPS.map((group) => ({
    key: group,
    name: copy.groups[group],
    results: START_GROUPS[group]
      .filter((event) => !taken.includes(event) && startName(event).toLowerCase().includes(sought))
      .map((event) => ({
        key: event,
        label: startName(event),
        detail: haveIt(flows, event),
        onChoose: () => {
          onDraft(startChosen(event));
        },
      })),
  }));
  return (
    <SearchMenu
      label={copy.find}
      value={draft.text}
      onChange={(text) => {
        onDraft({ text, event: null });
      }}
      groups={groups}
      none={copy.none}
      inPlace
      {...(draft.event === null ? {} : { open: false })}
      control={control}
      className={classes(styles.find, !inRow && styles.inForm)}
    />
  );
}

/** The same where a start is changed in its row: which flows start then too, under the box and read out with it. */
export function FindStartInRow({ too, ...props }: Omit<Props, "inRow"> & { readonly too: string | undefined }) {
  const id = useId();
  const { "aria-describedby": refused } = props.control;
  const says = too === undefined ? refused : classes(refused, id);
  return (
    <>
      <FindStart {...props} control={{ ...props.control, "aria-describedby": says }} inRow />
      {too !== undefined && (
        <span id={id} className={row.hint}>
          {too}
        </span>
      )}
    </>
  );
}
