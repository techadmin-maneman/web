// A drawer that changes one part of a kind of call, or adds to it. It is saved over the kind as it was read: where
// somebody else changed that first, the drawer says who and shows what they put there, and saves over it only when
// pressed again.

import { VERBS } from "@maneman/brand/action-icons";
import { AddForm } from "@maneman/ui/AddForm";
import { Button } from "@maneman/ui/Button";
import { CancelButton } from "@maneman/ui/CancelButton";
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { RefusedBoxes } from "@maneman/ui/Field";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { InlineMessage } from "@maneman/ui/InlineMessage";
import { Notice } from "@maneman/ui/Notice";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { usePressed, type Pressed } from "@maneman/ui/usePressed";
import { apiNow } from "@maneman/web-kit/clock";
import { todayInIndia } from "@maneman/web-kit/dates";
import { boxError, formError, type Failure } from "@maneman/web-kit/refusal";
import { useId, useState, type ReactNode } from "react";
import { callKinds as copy } from "../content/call-kinds.ts";
import { useUnsaved } from "../lib/Unsaved.tsx";
import { changesIn, newestShape, type CameFirst } from "./came-first.ts";
import type { Part } from "./changed-lines.ts";
import { useInSight } from "./in-sight.ts";
import { Theirs } from "./KindChanges.tsx";
import { kindsApi, type Kind, type KindGiven, type Shape } from "./kinds-api.ts";
import { saysFirst, sendOver } from "./sending.ts";

export interface EditProps {
  readonly kind: Kind;
  readonly onKind: (kind: Kind) => void;
  readonly onClose: () => void;
}

/**
 * A change made to a kind as it stands when it is sent, so what somebody else added to a list is kept with it; `live` is
 * the version calls go by.
 */
export interface Change {
  readonly given: (shape: Shape, live: Shape | null) => KindGiven;
  /** Whether a kind holds it already; the parts it gives are held as they are unless this says otherwise. */
  readonly isIn?: (shape: Shape) => boolean;
}

const holds = ({ given, isIn }: Change, shape: Shape, live: Shape | null): boolean =>
  isIn?.(shape) ??
  Object.entries(given(shape, live)).every(
    ([part, value]) => JSON.stringify(shape[part as keyof Shape]) === JSON.stringify(value),
  );

/** A refusal at the box it names: "finds.1.name.twice" is "name.name_twice", whose words are that box's own. */
function atItsBox(failure: Failure): Failure {
  const fields = failure.fields?.map((field) => {
    const parts = field.split(".");
    const [box, why] = [parts.at(-2) ?? field, parts.at(-1) ?? field];
    const own = `${box}_${why}`;
    return `${box}.${own in copy.changeErrors ? own : why}`;
  });
  return { ...failure, ...(fields === undefined ? {} : { fields }) };
}

interface Late {
  readonly first: CameFirst;
  readonly since: Shape;
  /** What takes it out, where that was refused, which Save does not do; else null. */
  readonly removeAgain: string | null;
}

/** Saves a change over the kind as the drawer last read it, and closes the drawer once it is kept. */
function useSave({ kind, onKind, onClose }: EditProps) {
  const [read, setRead] = useState(kind);
  const [late, setLate] = useState<Late | null>(null);
  const save = async (change: Change, removeAgain: string | null = null): Promise<Failure | null> => {
    setLate(null);
    const since = newestShape(read);
    const sent = await sendOver(read, {
      write: () =>
        kindsApi.change(read.id, { revision: read.revision, ...change.given(since, read.live?.shape ?? null) }),
      isIn: (now) => holds(change, newestShape(now), now.live?.shape ?? null),
      onKind,
    });
    if (sent.ok) {
      onClose();
      return null;
    }
    if (sent.now !== null) setRead(sent.now);
    if (sent.first === null) return atItsBox(sent.failure);
    setLate({ first: sent.first, since, removeAgain });
    return { code: "superseded" };
  };
  return { read, late, save };
}

/** What a drawer changes: its parts, or the one answer or line of them by its key. */
interface Own {
  readonly parts: readonly Part[];
  readonly itemKey?: string | undefined;
}

/** What came first, with what pressing again does to it, the kind now being `now`; `own` is null where it only adds. */
function saysLate({ first, removeAgain }: Late, now: Shape, own: Own | null): string {
  const words = saysFirst(first, todayInIndia(apiNow()));
  if (first.what === "retired" || first.what === "team") return words;
  if (removeAgain !== null) return `${words} ${removeAgain}`;
  if (own === null) return `${words} ${copy.first.addAgain}`;
  const { parts, itemKey } = own;
  if (itemKey !== undefined && ![...now.finds, ...now.scorecard].some(({ key }) => key === itemKey)) {
    return `${words} ${copy.first.putBack}`;
  }
  const over = changesIn(first).filter(
    (change) => parts.includes(change.part) && (itemKey === undefined || ("key" in change && change.key === itemKey)),
  );
  // One answer, or one line of the scorecard, is one whatever its part is called.
  const theirs = itemKey === undefined ? over.map(({ part }) => part) : [];
  // A draft let go leaves nothing of theirs for one's own to be in place of.
  return `${words} ${over.length > 0 && first.what !== "discarded" ? copy.first.replace(theirs) : copy.first.addYours}`;
}

interface DrawerProps extends EditProps {
  readonly title: string;
  /** The names the API refuses its boxes by. */
  readonly boxes: readonly string[];
  readonly children: ReactNode;
}

/** An answer or a line taken out, asked once. */
interface Removing {
  readonly asks: string;
  readonly body: string;
  /** Said where it was refused as somebody was first. */
  readonly again: string;
  readonly change: Change;
}

function Remove({ asks, body, busy, settling, onClick: onYes }: Pick<Removing, "asks" | "body"> & Pressed) {
  const [isAsked, setAsked] = useState(false);
  return (
    <>
      <Button
        variant="secondary"
        size="small"
        icon={VERBS.delete}
        busy={busy}
        settling={settling}
        onClick={() => {
          setAsked(true);
        }}
      >
        {copy.remove}
      </Button>
      {isAsked && (
        <ConfirmSheet
          title={asks}
          body={body}
          yes={copy.remove}
          no={copy.removing.no}
          onYes={() => {
            setAsked(false);
            onYes();
          }}
          onNo={() => {
            setAsked(false);
          }}
        />
      )}
    </>
  );
}

export function EditDrawer(
  props: DrawerProps & {
    /** The parts it changes. */
    readonly parts: readonly Part[];
    /** The parts it has boxes for, where it changes only some of them. */
    readonly holds?: readonly Part[];
    /** The answer or the line it changes, where it is one of a list. */
    readonly itemKey?: string;
    /** What is typed; else the box that cannot be sent as it is, "low_below". */
    readonly change: Change | { readonly wrong: string };
    readonly removing?: Removing;
  },
) {
  const { kind, title, parts, itemKey, boxes, change, removing, onClose, children } = props;
  const formId = useId();
  const [busy, once] = useOneAtATime();
  const [failure, setFailure] = useState<Failure | null>(null);
  const { read, late, save } = useSave(props);
  const line = useInSight(late);
  const { close, within, question } = useUnsaved(onClose);
  const send = (what: Change | { readonly wrong: string }, removeAgain: string | null = null) =>
    once(async () => {
      setFailure(null);
      setFailure("wrong" in what ? { code: "invalid_request", fields: [what.wrong] } : await save(what, removeAgain));
    });
  const removal = usePressed(busy)("remove", () => {
    if (removing !== undefined) void send(removing.change, removing.again);
  });
  const refusal = late === null ? formError(copy.changeErrors, failure, boxes) : null;
  const foot = (
    <>
      <CancelButton disabled={busy} onClick={close} />
      <Button variant="primary" type="submit" form={formId} busy={busy && !removal.busy} settling={removal.busy}>
        {copy.save}
      </Button>
      {removing !== undefined && <Remove asks={removing.asks} body={removing.body} {...removal} />}
      {refusal !== null && <InlineMessage tone="error">{refusal}</InlineMessage>}
    </>
  );
  return (
    <FormDrawer title={title} sub={kind.name} busy={busy} foot={foot} onClose={close}>
      {late !== null && (
        <Notice tone="bad">
          <span ref={line} role="alert">
            {saysLate(late, newestShape(read), { parts, itemKey })}
          </span>
        </Notice>
      )}
      <form
        id={formId}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void send(change);
        }}
      >
        <RefusedBoxes.Provider value={(box) => boxError(copy.changeErrors, failure, box)}>
          {within(children)}
        </RefusedBoxes.Provider>
      </form>
      {late !== null && <Theirs {...late} now={read} own={props.holds ?? parts} />}
      {question}
    </FormDrawer>
  );
}

export function AddDrawer(
  props: DrawerProps & {
    readonly change: Change;
    /** The box with no answer yet that it cannot go without, as AddForm has it. */
    readonly missing: string | null;
  },
) {
  const { kind, title, boxes, change, missing, onClose, children } = props;
  const { read, late, save } = useSave(props);
  const { close, within, question } = useUnsaved(onClose);
  return (
    <FormDrawer title={title} sub={kind.name} onClose={close}>
      <AddForm
        title={title}
        words={{ add: title }}
        errors={{
          ...copy.changeErrors,
          ...(late === null ? {} : { superseded: saysLate(late, newestShape(read), null) }),
        }}
        boxes={boxes}
        missing={missing}
        send={async () => {
          const failure = await save(change);
          return failure === null ? { ok: true, body: null } : { ok: false, ...failure };
        }}
        onAdded={() => undefined}
        onCancel={close}
      >
        {within(children)}
      </AddForm>
      {late !== null && <Theirs {...late} now={read} />}
      {question}
    </FormDrawer>
  );
}
