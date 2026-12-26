// A new branch, in its drawer (./AddDrawer.tsx): what each path asks and where it leads, in the order they are asked, then
// everyone else.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { ICONS } from "@maneman/brand/icons";
import { AddForm } from "@maneman/ui/AddForm";
import { Button } from "@maneman/ui/Button";
import { classes } from "@maneman/ui/classes";
import { Field } from "@maneman/ui/Field";
import { IconButton } from "@maneman/ui/IconButton";
import form from "@maneman/ui/forms.module.css";
import { useMemo, useState, type Ref } from "react";
import { drawers as copy, editing as words } from "../content/flow-drawers.ts";
import { asksOf, leadsAt, placesFor, sendAdded, type AddTo } from "./adding.ts";
import { askChoices, keyOf, type Condition } from "./conditions.ts";
import { branchAdded, freshId, ON } from "./flow-edit.ts";
import { KeySelect } from "./KeySelect.tsx";
import { upper, type FlowRead } from "./step-words.ts";
import { useAddedBox } from "./useAddedBox.ts";
import styles from "./step-drawer.module.css";

/** A path as its two boxes hold it: what it asks, by its key, empty until chosen, and where it leads. */
interface Asked {
  readonly is: string;
  readonly to: string;
}
type Choices = readonly (readonly [key: string, words: string])[];

/** A line of the form to itself, so that no condition is cut. */
const LINE = classes(form.field, form.wide);

const boxOf = (at: number): string => `is${String(at)}`;

function PathBoxes(props: {
  readonly at: number;
  readonly asked: Asked;
  readonly asks: Choices;
  readonly leads: Choices;
  readonly type: (next: Asked) => void;
  /** Null for the first, which a branch cannot be without. */
  readonly onRemove: (() => void) | null;
  readonly holder: Ref<HTMLDivElement>;
}) {
  const { at, asked, asks, leads, type, onRemove, holder } = props;
  return (
    <div className={classes(form.fields, form.wide, styles.asked)} ref={holder}>
      <Field label={at === 0 ? copy.if : copy.orIf} className={LINE} box={boxOf(at)}>
        {(control) => (
          <span className={styles.pair}>
            <KeySelect
              control={control}
              value={asked.is}
              choices={asks}
              onChange={(is) => {
                type({ ...asked, is });
              }}
            />
            {onRemove !== null && (
              <IconButton
                d={ICONS.cross}
                size="small"
                label={words.removeAsk}
                onClick={(event) => {
                  // The first box stays whichever goes, and takes the keyboard.
                  event.currentTarget.closest("form")?.querySelector("select")?.focus();
                  onRemove();
                }}
              />
            )}
          </span>
        )}
      </Field>
      <Field label={copy.then} className={LINE}>
        {(control) => (
          <KeySelect
            control={control}
            value={asked.to}
            choices={leads}
            onChange={(to) => {
              type({ ...asked, to });
            }}
          />
        )}
      </Field>
    </div>
  );
}

/** The paths in the order they are asked, and the button for another while one is left to ask. */
function Paths(props: {
  readonly flow: FlowRead;
  readonly asks: readonly Condition[];
  readonly paths: readonly Asked[];
  readonly leads: Choices;
  readonly setPaths: (next: readonly Asked[]) => void;
}) {
  const { flow, asks, paths, leads, setPaths } = props;
  const last = useAddedBox<HTMLDivElement>(paths.length);
  const isAsked = (key: string) => paths.some(({ is }) => is === key);
  const removeAt = (at: number) => () => {
    setPaths(paths.toSpliced(at, 1));
  };
  return (
    <>
      {paths.map((asked, at) => (
        <PathBoxes
          key={String(at)}
          at={at}
          asked={asked}
          asks={askChoices(
            flow,
            asks.filter((each) => keyOf(each) === asked.is || !isAsked(keyOf(each))),
          )}
          leads={leads}
          type={(next) => {
            setPaths(paths.with(at, next));
          }}
          onRemove={at === 0 ? null : removeAt(at)}
          holder={at === paths.length - 1 ? last : null}
        />
      ))}
      {paths.length < asks.length && (
        <div>
          <Button
            variant="secondary"
            size="small"
            icon={ACTION_ICONS.plus}
            onClick={() => {
              setPaths([...paths, { is: "", to: ON }]);
            }}
          >
            {words.add.condition}
          </Button>
        </div>
      )}
    </>
  );
}

/** Where a path from a place may lead: on, and to each later step the flow would take it to. */
const leadsFrom = ({ flow, editing }: AddTo, place: string, id: string): Choices => [
  [ON, upper(copy.goesOn)],
  ...leadsAt(flow, place).filter(([to]) => {
    const paths = [{ when: asksOf(flow, place).slice(0, 1), to }];
    return editing.allows(branchAdded(flow, place, { id, paths, otherwise: ON }));
  }),
];

export function AddBranch({ to, place: first, onDone }: { to: AddTo; place: string; onDone: () => void }) {
  const { flow, editing } = to;
  const [place, setPlace] = useState(first);
  const [paths, setPaths] = useState<readonly Asked[]>([{ is: "", to: ON }]);
  const [otherwise, setOtherwise] = useState(ON);
  const places = useMemo(() => placesFor(to, "branch"), [to]);
  const id = freshId("branch", editing.versions);
  const leads = useMemo(() => leadsFrom(to, place, id), [to, place, id]);
  const asks = asksOf(flow, place);
  const blank = paths.findIndex(({ is }) => is === "");
  const added = () => {
    const asked = paths.map(({ is, to: next }) => ({ when: asks.filter((each) => keyOf(each) === is), to: next }));
    return branchAdded(flow, place, { id, paths: asked, otherwise });
  };
  const goTo = (next: string) => {
    const offered = new Set(leadsFrom(to, next, id).map(([step]) => step));
    const still = (step: string) => (offered.has(step) ? step : ON);
    // What a path asks of a step that is not before the new place is to be chosen again.
    const known = new Set(asksOf(flow, next).map(keyOf));
    setPlace(next);
    setPaths(paths.map(({ is, to: leadsTo }) => ({ is: known.has(is) ? is : "", to: still(leadsTo) })));
    setOtherwise(still(otherwise));
  };
  return (
    <AddForm
      title={words.add.branch}
      titledByPanel
      words={{ add: words.add.branch }}
      errors={{
        ...editing.errors,
        skips: words.add.skips,
        ...Object.fromEntries(paths.map((_, at) => [boxOf(at), words.add.is])),
      }}
      boxes={paths.map((_, at) => boxOf(at))}
      missing={blank === -1 ? null : boxOf(blank)}
      send={() => sendAdded(editing, added(), "skips")}
      onAdded={onDone}
      onCancel={onDone}
    >
      <div className={form.fields}>
        <Field label={copy.comesAfter} className={LINE}>
          {(control) => <KeySelect control={control} value={place} choices={places} onChange={goTo} />}
        </Field>
        <Paths flow={flow} asks={asks} paths={paths} leads={leads} setPaths={setPaths} />
        <Field label={words.add.otherwise} className={LINE}>
          {(control) => <KeySelect control={control} value={otherwise} choices={leads} onChange={setOtherwise} />}
        </Field>
      </div>
    </AddForm>
  );
}
