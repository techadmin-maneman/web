// The rows of a step's drawer that are changed where they read (./StepDrawer.tsx): one of a few choices, each offered
// only where the flow would take it, and the step's place.

import { ChoiceRow, ReadRow } from "@maneman/ui/RecordRows";
import type { FlowDefinition } from "@rules/policy/flows.ts";
import type { ReactNode } from "react";
import { drawers as copy } from "../content/flow-drawers.ts";
import { comesAfter, placesIn } from "./drawer-words.ts";
import { moved, switched } from "./flow-edit.ts";
import type { FlowPage } from "./flow-view.ts";

/** A choice by its key and its words, and the flow with it made; null where it cannot be. */
export type Pick = readonly [key: string, words: string, now: FlowDefinition | null];

/** One of a few choices. It only reads where there is no other to choose. */
export function PickRow(props: {
  readonly page: FlowPage;
  readonly label: string;
  /** The one that stands, by its key, and how it reads. */
  readonly value: string;
  readonly shown: string;
  /** The same as it stands on the row, where that is more than its words. */
  readonly read?: ReactNode;
  readonly picks: readonly Pick[];
  /** Its box the row's whole line while it is changed, as its choices are as long as a sentence. */
  readonly wholeLine?: boolean;
}) {
  const { label, value, shown, read = shown, picks, wholeLine } = props;
  const { editing } = props.page;
  const others = editing === null ? [] : picks.filter(([key, , now]) => key !== value && editing.allows(now));
  if (editing === null || others.length === 0) return <ReadRow label={label} value={read} />;
  // The one that stands keeps its place among the rest, by the words it reads as.
  const offered = picks.filter((pick) => pick[0] === value || others.includes(pick));
  const choices = offered.map(([key, words]) => [key, key === value ? shown : words] as const);
  return (
    <ChoiceRow
      label={label}
      mayChange
      wholeLine={wholeLine}
      value={value}
      shown={read}
      choices={choices.some(([key]) => key === value) ? choices : [[value, shown], ...choices]}
      save={async (key) => {
        const now = others.find(([each]) => each === key)?.[2] ?? null;
        return now === null ? null : editing.keep(now);
      }}
    />
  );
}

/** What stands for the place a step has now, among the places it could have. */
const HERE = "here";

export function AfterRow({ page, id }: { page: FlowPage; id: string }) {
  const { flow, tree, editing } = page;
  const picks = editing === null ? [] : placesIn(flow, tree).filter(([place]) => place !== id);
  return (
    <PickRow
      page={page}
      label={copy.comesAfter}
      wholeLine
      value={HERE}
      shown={comesAfter(flow, id)}
      picks={picks.map(([place, words]) => [place, words, moved(flow, id, place)])}
    />
  );
}

export function StatusRow({ page, id, isOff }: { page: FlowPage; id: string; isOff: boolean }) {
  const { definition } = page.flow;
  return (
    <PickRow
      page={page}
      label={copy.status}
      value={isOff ? "off" : "on"}
      shown={isOff ? copy.off : copy.on}
      picks={[
        ["on", copy.on, switched(definition, id, true)],
        ["off", copy.off, switched(definition, id, false)],
      ]}
    />
  );
}
