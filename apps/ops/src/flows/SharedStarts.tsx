// The other flows that start from the same thing as one about to go live, and whether each stays on: asked where it is
// published (./PublishDrawer.tsx) or switched on (./SwitchFlow.tsx), and written with it (docs/decisions/0436-flows-as-data.md).

import { classes } from "@maneman/ui/classes";
import { Field } from "@maneman/ui/Field";
import { ReadRow } from "@maneman/ui/RecordRows";
import { Segmented } from "@maneman/ui/Segmented";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { typeLook } from "@maneman/ui/type";
import form from "@maneman/ui/forms.module.css";
import { useLoad, valueOfLoad } from "@maneman/ui/useLoad";
import { Fragment, useRef, useState, type ReactNode, type Ref } from "react";
import type { FlowDefinition } from "@rules/policy/flows.ts";
import { sharing as copy } from "../content/flow-making.ts";
import { EVENTS } from "../content/flows.ts";
import styles from "./flow-screen.module.css";
import { flowsApi, type FlowSummary } from "./flows-api.ts";
import publish from "./publish-drawer.module.css";
import { sharedWith, type SharedStart } from "./starts.ts";
import { eitherWords, lower } from "./step-words.ts";

/** What is said of each other flow, by its ID. */
export type Others = Readonly<Record<string, "on" | "off">>;

const CHOICES = [
  ["on", copy.choices.on],
  ["off", copy.choices.off],
] as const;
const NOTHING_SHARED = () => Promise.resolve({ ok: true as const, body: { flows: [] as FlowSummary[] } });

type Shared = SharedStart<FlowSummary>;
const alsoWords = ({ events }: Shared): string => lower(eitherWords(events.map((event) => EVENTS[event])));

interface Going {
  readonly flow: { readonly id: string; readonly made: boolean };
  /** The version it takes over from; null where it goes on. */
  readonly was: FlowDefinition | null;
  readonly now: FlowDefinition;
  /** Whether it is on once this is done: one published while it is off shares nothing yet. */
  readonly goesOn: boolean;
  /** While it is sent, what was chosen stands. */
  readonly busy: boolean;
}

const takes = ({ starts, only_for }: FlowDefinition): string =>
  JSON.stringify([starts.map(({ event }) => event), only_for]);

export interface Sharing {
  /** The rows, or that they are being read; null where no other flow starts then. */
  readonly section: ReactNode;
  readonly isRead: boolean;
  /** What was chosen, to send; null, and said by each, where one is not chosen yet. */
  readonly choose: () => Others | null;
  /** The names of those chosen to go off, to say so once they have. */
  readonly goingOff: readonly string[];
  readonly reread: () => Promise<void>;
}

/** Goes to the first of the flows with nothing chosen, which a tall drawer may hold out of sight. */
function toFirstMissing(section: HTMLElement | null): void {
  const unchosen = "[role=radiogroup]:not(:has([aria-checked=true])) [role=radio]";
  const first = section?.parentElement?.querySelector<HTMLElement>(unchosen);
  first?.scrollIntoView({ block: "center" });
  first?.focus({ preventScroll: true });
}

export function useSharing({ flow, was, now, goesOn, busy }: Going): Sharing {
  const firstSection = useRef<HTMLElement>(null);
  const mayShare = goesOn && (was === null || takes(was) !== takes(now));
  const [loaded, retry, , reread] = useLoad(mayShare ? flowsApi.flows : NOTHING_SHARED);
  const [chosen, setChosen] = useState<Others>({});
  const [isMissing, setMissing] = useState(false);
  const shared = mayShare ? sharedWith(valueOfLoad(loaded)?.flows ?? [], flow, { was, now }) : [];
  const asked = shared.filter(({ isAsked }) => isAsked).map((each) => each.flow.id);
  const others = Object.fromEntries(Object.entries(chosen).filter(([id]) => asked.includes(id)));
  const isRead = !mayShare || loaded.state === "loaded";
  return {
    isRead,
    goingOff: [...new Set(shared.flatMap((each) => (others[each.flow.id] === "off" ? each.flow.name : [])))],
    choose: () => {
      const isWhole = asked.every((id) => others[id] !== undefined);
      setMissing(!isWhole);
      if (isWhole) return others;
      requestAnimationFrame(() => {
        toFirstMissing(firstSection.current);
      });
      return null;
    },
    reread,
    section: isRead ? (
      <SharedStarts
        first={firstSection}
        shared={shared}
        others={others}
        isMissing={isMissing}
        busy={busy}
        onChoice={(id, stays) => {
          setChosen((before) => ({ ...before, [id]: stays }));
        }}
      />
    ) : (
      <section className={form.group}>
        {loaded.state === "failed" ? (
          <PanelFailed onRetry={retry} requestId={loaded.requestId} />
        ) : (
          <PanelLoading shape="box" />
        )}
      </section>
    ),
  };
}

interface RowsProps {
  readonly shared: readonly Shared[];
  readonly others: Others;
  readonly isMissing: boolean;
  readonly busy: boolean;
  readonly onChoice: (id: string, stays: "on" | "off") => void;
}

function OtherFlow({ each, others, isMissing, busy, onChoice }: Omit<RowsProps, "shared"> & { readonly each: Shared }) {
  const { id, name, in_it } = each.flow;
  const inIt = in_it ?? 0;
  const stays = others[id];
  return (
    <Field
      label={name}
      className={form.field}
      hint={stays === "off" && inIt > 0 ? copy.finish(inIt) : undefined}
      error={isMissing && stays === undefined ? copy.choose : undefined}
    >
      {() => (
        <Segmented
          className={styles.choice}
          label={name}
          options={CHOICES}
          disabled={busy}
          value={stays ?? null}
          onChange={(to) => {
            onChoice(id, to);
          }}
        />
      )}
    </Field>
  );
}

/** Those that share one start under its name, then those that share another. */
function SharedStarts({ first, shared, ...rest }: RowsProps & { readonly first: Ref<HTMLElement> }) {
  const named = [...new Set(shared.map(alsoWords))];
  return (
    <>
      {named.map((words, at) => {
        const these = shared.filter((each) => alsoWords(each) === words);
        const locked = these.filter(({ isAsked }) => !isAsked);
        return (
          <section key={words} ref={at === 0 ? first : undefined} className={classes(form.group, publish.also)}>
            <h3 className={typeLook("card", form.ruleTitle)}>{copy.also(words, these.length)}</h3>
            {these
              .filter(({ isAsked }) => isAsked)
              .map((each) => (
                <Fragment key={each.flow.id}>
                  <OtherFlow each={each} {...rest} />
                </Fragment>
              ))}
            {locked.length > 0 && (
              <div className={publish.rows}>
                {locked.map(({ flow: { id, name } }) => (
                  <ReadRow key={id} label={name} value={copy.staysOn} />
                ))}
              </div>
            )}
          </section>
        );
      })}
    </>
  );
}
