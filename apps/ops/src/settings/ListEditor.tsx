// One list of the job sheet (ADR 0087): its items' words change where they read, and its own buttons move, take off or
// put back an item, each change saved at once (ADR 0212). Every item keeps its code, so a phone holding the old list
// still sends what the API understands. A checklist's item also has the words the client's record shows, empty for a
// step only the technician needs.

import { VERBS } from "@maneman/brand/action-icons";
import { Toast } from "@maneman/ui/Toast";
import { Button } from "@maneman/ui/Button";
import { EditableRow } from "@maneman/ui/EditableRow";
import { Field, TextInput } from "@maneman/ui/Field";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { usePressed } from "@maneman/ui/usePressed";
import { longDate } from "@maneman/web-kit/dates";
import { errorText } from "@maneman/web-kit/refusal";
import { useEffect, useId, useRef, useState, type Ref } from "react";
import { Panel } from "@maneman/ui/Panel";
import type { Answer, JobSheet, JobSheetItemSent, JobSheetList } from "../api.ts";
import { AddForm } from "@maneman/ui/AddForm";
import { RefusedPress } from "@maneman/ui/Refusal";
import { typeLook } from "@maneman/ui/type";
import form from "@maneman/ui/forms.module.css";
import { EDITING } from "../content/common.ts";
import { settings } from "../content/settings.ts";
import { whoWords } from "../lib/who.ts";
import { useSaid } from "../lib/said.ts";
import { Moves } from "../lib/Moves.tsx";
import { useListKeyboard } from "../lib/useListKeyboard.ts";
import ordered from "../lib/moves.module.css";
import styles from "./list-editor.module.css";

const copy = settings.jobSheet;

/** An item as the editor reads it: a checklist's also says what the client reads, null for nothing. */
interface ListItem {
  readonly code: string;
  readonly label: string;
  readonly client?: string | null;
}

/** A list as the editor reads it. */
type EditedList = Pick<JobSheetList, "set_by" | "set_at"> & {
  readonly items: readonly ListItem[];
  readonly retired: readonly ListItem[];
};

/** An item as it is sent: a new one has no code yet. */
interface Line {
  readonly code: string | null;
  readonly label: string;
  readonly client?: string | null;
}

/** What a save sends: each item by its code where it has one, a checklist's with the client's words or none. */
const itemsSent = (lines: readonly Line[], withClient: boolean): JobSheetItemSent[] =>
  lines.map((line) => {
    const words = line.code === null ? { label: line.label.trim() } : { code: line.code, label: line.label.trim() };
    if (!withClient) return words;
    const client = (line.client ?? "").trim();
    return { ...words, client: client === "" ? null : client };
  });

const setLineOf = (list: EditedList): string =>
  list.set_by === null || list.set_at === null
    ? copy.committed
    : copy.setBy(whoWords(list.set_by), longDate(list.set_at));

/** The list as a person whose access does not let them change it reads it: its items, in their order. */
export function ListRead({ title, list }: { title: string; list: EditedList }) {
  const titleId = useId();
  return (
    <Panel titleId={titleId} title={title}>
      <div className={styles.body}>
        <p className={typeLook("secondary", form.set)}>{setLineOf(list)}</p>
        <ol className={styles.items}>
          {list.items.map((item) => (
            <li className={styles.readItem} key={item.code}>
              {item.label}
            </li>
          ))}
        </ol>
      </div>
    </Panel>
  );
}

interface Props {
  readonly id: string;
  readonly title: string;
  readonly list: EditedList;
  readonly most: number;
  readonly longest: number;
  readonly itemLabel: (position: number) => string;
  /** A checklist's: the name of an item's box for the client's words. A list without them has none. */
  readonly clientLabel?: (position: number) => string;
  readonly addLabel: string;
  /** The list's write, which each change sends whole. */
  readonly send: (items: JobSheetItemSent[]) => Promise<Answer<JobSheet>>;
  readonly onSaved: (sheet: JobSheet) => void;
}

/** An item's words: the technician's, and on a checklist the client's beneath them. */
interface Words {
  readonly label: string;
  readonly client: string;
}

function ItemRow(props: {
  readonly item: ListItem;
  readonly position: number;
  readonly editor: Props;
  readonly save: (words: Words) => Promise<string | null>;
}) {
  const { item, position, editor } = props;
  const withClient = editor.clientLabel !== undefined && item.client !== item.label;
  return (
    <EditableRow<Words>
      item
      className={ordered.row}
      label={editor.itemLabel(position)}
      words={EDITING}
      value={
        <>
          {item.label}
          {withClient && (
            <span className={typeLook("secondary", styles.clientWords)}>{item.client ?? copy.clientNone}</span>
          )}
        </>
      }
      start={() => ({ label: item.label, client: item.client ?? "" })}
      save={props.save}
    >
      {(control, draft, edit) => (
        <span className={styles.boxes}>
          <TextInput
            {...control}
            width="area"
            maxLength={editor.longest}
            value={draft.label}
            onChange={(event) => {
              edit({ ...draft, label: event.target.value });
            }}
          />
          {editor.clientLabel !== undefined && (
            <TextInput
              width="area"
              maxLength={editor.longest}
              aria-label={editor.clientLabel(position)}
              placeholder={copy.clientNone}
              value={draft.client}
              onChange={(event) => {
                edit({ ...draft, client: event.target.value });
              }}
            />
          )}
        </span>
      )}
    </EditableRow>
  );
}

/** A new item, at the list's foot. */
function AddItem(props: {
  readonly editor: Props;
  readonly add: (words: Words) => ReturnType<Props["send"]>;
  readonly onDone: () => void;
}) {
  const { editor } = props;
  const [words, setWords] = useState<Words>({ label: "", client: "" });
  return (
    <AddForm
      title={editor.addLabel}
      words={{ add: copy.addButton }}
      errors={copy.errors}
      boxes={["label", "client"]}
      send={() => props.add(words)}
      onAdded={props.onDone}
      onCancel={props.onDone}
    >
      <div className={form.fields}>
        <Field label={editor.itemLabel(editor.list.items.length + 1)} className={form.field} box="label">
          {(control) => (
            <TextInput
              {...control}
              // Asked for from the list's head, the boxes open at its foot: the keyboard, and the page, go to them.
              autoFocus
              width="area"
              maxLength={editor.longest}
              value={words.label}
              onChange={(event) => {
                setWords({ ...words, label: event.target.value });
              }}
            />
          )}
        </Field>
        {editor.clientLabel !== undefined && (
          <Field label={editor.clientLabel(editor.list.items.length + 1)} className={form.field} box="client">
            {(control) => (
              <TextInput
                {...control}
                width="area"
                maxLength={editor.longest}
                placeholder={copy.clientNone}
                value={words.client}
                onChange={(event) => {
                  setWords({ ...words, client: event.target.value });
                }}
              />
            )}
          </Field>
        )}
      </div>
    </AddForm>
  );
}

/** What is off the list, each able to go back on while there is room. */
function Removed(props: {
  off: readonly ListItem[];
  full: boolean;
  busy: boolean;
  onPutBack: (item: ListItem) => void;
}) {
  const pressed = usePressed(props.busy);
  return (
    <div className={styles.retired}>
      <p className={typeLook("body", styles.retiredTitle)}>{copy.retired}</p>
      <ul className={styles.retiredList}>
        {props.off.map((item) => (
          <li className={typeLook("body", styles.retiredItem)} key={item.code}>
            <span>{item.label}</span>
            <Button
              icon={VERBS.restore}
              variant="secondary"
              size="small"
              aria-label={copy.putBack(item.label)}
              {...pressed(
                item.code,
                () => {
                  props.onPutBack(item);
                },
                props.full,
              )}
            >
              {copy.putBackButton}
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The list's writes: each sends it whole; a move, a removal or a putting back says what it came to beneath it, or at the window's foot where it was refused. */
function useListSaves(props: Props) {
  const [said, say] = useSaid();
  /** Refused of the list as it stood: changed since, there is nothing to try again. */
  const [refused, setRefused] = useState<{
    readonly said: string;
    readonly name: string;
    readonly next: readonly Line[];
    readonly of: Props["list"];
  } | null>(null);
  const [busy, once] = useOneAtATime();
  const errors = {
    ...copy.errors,
    items: copy.limits.items(props.most),
    label: copy.limits.label(props.longest),
    client: copy.limits.client(props.longest),
  };
  const send = async (next: readonly Line[]) => {
    const answer = await props.send(itemsSent(next, props.clientLabel !== undefined));
    if (answer.ok) props.onSaved(answer.body);
    return answer;
  };
  /** `name`: the line pressed, which a refusal is said of. */
  const press = (name: string, next: readonly Line[]) =>
    once(async () => {
      say(null);
      setRefused(null);
      const answer = await send(next);
      if (answer.ok) say(copy.saved);
      else setRefused({ said: errorText(errors, answer), name, next, of: props.list });
    });
  const refusal = refused !== null && (
    <RefusedPress
      row={refused.name}
      said={refused.said}
      again={refused.of === props.list ? () => void press(refused.name, refused.next) : undefined}
    />
  );
  return { said, refusal, busy, errors, send, press };
}

/** In the list's head, as the redesign draws it: another item, written at the list's foot, while the list has room. */
function AddButton(props: { editor: Props; adding: boolean; onAdd: () => void; ref: Ref<HTMLButtonElement> }) {
  return (
    <Button
      ref={props.ref}
      icon={VERBS.add}
      variant="secondary"
      size="small"
      disabled={props.adding || props.editor.list.items.length >= props.editor.most}
      onClick={props.onAdd}
    >
      {props.editor.addLabel}
    </Button>
  );
}

/**
 * Added or put aside, the keyboard goes back to the head's add, where it came from; to the list's heading where that
 * add has filled the list, and Add waits. Judged once the list has drawn without the box, not on the next frame, which
 * a slow phone can reach while Add is still held.
 */
function useHandBack(adding: boolean) {
  const add = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const wasAdding = useRef(false);
  useEffect(() => {
    if (!adding && wasAdding.current) {
      const button = add.current;
      const waits = button === null || button.disabled || button.getAttribute("aria-disabled") === "true";
      (waits ? heading.current : button)?.focus();
    }
    wasAdding.current = adding;
  }, [adding]);
  return { add, heading };
}

/** The list with one line moved from one place to another. */
function moved(lines: readonly Line[], from: number, to: number): Line[] {
  const next = [...lines];
  const [line] = next.splice(from, 1);
  if (line !== undefined) next.splice(to, 0, line);
  return next;
}

export function ListEditor(props: Props) {
  const { title, list, most } = props;
  const withClient = props.clientLabel !== undefined;
  const { said, refusal, busy, errors, send, press } = useListSaves(props);
  const lines: readonly Line[] = list.items;
  const [adding, setAdding] = useState(false);
  const { add, heading } = useHandBack(adding);
  const keyboard = useListKeyboard<HTMLDivElement>(busy);
  const addButton = (
    <AddButton
      ref={add}
      editor={props}
      adding={adding}
      onAdd={() => {
        setAdding(true);
      }}
    />
  );
  return (
    <Panel titleId={`${props.id}-title`} title={title} actions={addButton} headingRef={heading}>
      <div {...keyboard} className={styles.body}>
        <p className={typeLook("secondary", form.set)}>{setLineOf(list)}</p>
        {withClient && <p className={typeLook("secondary", form.set)}>{copy.clientNote}</p>}
        <ol className={styles.items} data-roomed="">
          {list.items.map((item, index) => {
            const name = item.label;
            return (
              <li className={ordered.item} key={item.code}>
                <ItemRow
                  item={item}
                  position={index + 1}
                  editor={props}
                  save={async (words) => {
                    const answer = await send(
                      lines.map((line, at) =>
                        at === index ? { ...line, label: words.label, client: words.client } : line,
                      ),
                    );
                    return answer.ok ? null : errorText(errors, answer);
                  }}
                />
                <Moves
                  words={{ up: copy.up(name), down: copy.down(name), remove: copy.remove(name) }}
                  busy={busy}
                  onUp={index === 0 ? null : () => void press(name, moved(lines, index, index - 1))}
                  onDown={index === lines.length - 1 ? null : () => void press(name, moved(lines, index, index + 1))}
                  onRemove={() =>
                    void press(
                      name,
                      lines.filter((_, at) => at !== index),
                    )
                  }
                />
              </li>
            );
          })}
        </ol>
        {said !== null && <Toast key={said.nth}>{said.words}</Toast>}
        {refusal}
        {adding && (
          <AddItem
            editor={props}
            add={(words) => send([...lines, { code: null, label: words.label, client: words.client }])}
            onDone={() => {
              setAdding(false);
            }}
          />
        )}
        {list.retired.length > 0 && (
          <Removed
            off={list.retired}
            full={lines.length >= most}
            busy={busy}
            onPutBack={(item) => void press(item.label, [...lines, item])}
          />
        )}
      </div>
    </Panel>
  );
}
