// A new record's few boxes and its Add (docs/decisions/0212-editing-in-place.md): Enter or Add sends it, Cancel puts
// it away. A refusal is said on the box it names, else above its buttons, and nothing typed is lost: in a drawer, where
// its buttons stand at the foot, it asks before it is left with something typed (./leave-first.tsx).

import { VERBS } from "@maneman/brand/action-icons";
import { ActionBar } from "./ActionBar.tsx";
import { Button } from "./Button.tsx";
import { CancelButton } from "./CancelButton.tsx";
import { Fieldset, RefusedBoxes } from "./Field.tsx";
import { goToUnread } from "./marked.ts";
import { useOneAtATime } from "./useOneAtATime.ts";
import { boxError, errorText, type Failure } from "@maneman/web-kit/refusal";
import { useContext, useMemo, useState, type ReactNode } from "react";
import { InDrawer } from "./Drawer.tsx";
import { DrawerChanged } from "./hold-open.ts";
import { useAsksFirst } from "./leave-first.tsx";
import { Refused } from "./Refusal.tsx";
import form from "./forms.module.css";

type Answer<Body> = { readonly ok: true; readonly body: Body } | ({ readonly ok: false } & Failure);

function CancelOrAdd(props: {
  readonly busy: boolean;
  readonly add: string;
  readonly icon: string | null;
  readonly onCancel: (() => void) | null;
  readonly ask: (go: () => void) => void;
}) {
  const { onCancel, ask } = props;
  const cancel = onCancel !== null && (
    <CancelButton
      disabled={props.busy}
      onClick={() => {
        ask(onCancel);
      }}
    />
  );
  return (
    <ActionBar cancel={cancel}>
      <Button variant="primary" type="submit" busy={props.busy} icon={props.icon ?? undefined}>
        {props.add}
      </Button>
    </ActionBar>
  );
}

export function AddForm<Body>(props: {
  /** What it adds: "Add a consumable". */
  readonly title: string;
  /** Its panel's title already says what it adds, so the form's own is read aloud only. */
  readonly titledByPanel?: boolean;
  readonly words: { readonly add: string };
  /** Before its button's words: a plus unless said; null for what adds nothing. */
  readonly icon?: string | null;
  readonly errors: Readonly<Record<string, string>>;
  /** The names the API refuses the boxes by, each a Field's `box`, which says its own refusal. */
  readonly boxes: readonly string[];
  /**
   * The box with no answer yet that the form cannot go without, or several, by names among `boxes`. Sent so, it goes
   * nowhere, and each says its words until it is answered.
   */
  readonly missing?: string | readonly string[] | null;
  readonly send: () => Promise<Answer<Body>>;
  readonly onAdded: (body: Body) => void | Promise<void>;
  /** Null where there is nothing to go back to, as for a list's first item. */
  readonly onCancel: (() => void) | null;
  /** What is lost where it is left half filled: what it adds, or a change; false where its drawer asks for it. */
  readonly asks?: "adding" | "changing" | false;
  /** Its question (./ConfirmSheet.tsx), for what cannot be taken back: what its act and its No do. */
  readonly question?: (onYes: () => Promise<string | null>, onNo: () => void) => ReactNode;
  readonly children: ReactNode;
}) {
  const { asks = "adding", icon = VERBS.add, onCancel } = props;
  const inDrawer = useContext(InDrawer);
  const [busy, once] = useOneAtATime();
  const [isUnsure, setIsUnsure] = useState(false);
  const first = useAsksFirst(asks === false || !inDrawer ? null : asks, busy, isUnsure);
  const missing = [props.missing ?? []].flat().join(" ");
  const [refused, setFailed] = useState<Failure | null>(null);
  const [incomplete, setIncomplete] = useState(false);
  const failed = useMemo(
    () => (incomplete && missing !== "" ? { code: "invalid_request", fields: missing.split(" ") } : refused),
    [incomplete, missing, refused],
  );
  const [asking, setAsking] = useState(false);
  /** Null once added, or why not. */
  const send = async (): Promise<Failure | null> => {
    const answer = await props.send();
    if (!answer.ok) {
      // Until something is added: a second try refused does not say the first was.
      if (answer.code === "unconfirmed") setIsUnsure(true);
      return answer;
    }
    setIsUnsure(false);
    first.untouch();
    // Its entry in the history is on its way out before a move to what was added, which waits for it.
    await Promise.resolve();
    await props.onAdded(answer.body);
    return null;
  };
  const add = () =>
    once(async () => {
      setFailed(null);
      setIncomplete(missing !== "");
      if (missing !== "") return;
      if (props.question === undefined) setFailed(await send());
      else setAsking(true);
    });
  const answered = () => send().then((failure) => (failure === null ? null : errorText(props.errors, failure)));
  return (
    <>
      <form
        noValidate
        {...first.listens}
        onSubmit={(event) => {
          event.preventDefault();
          if (!goToUnread(event.currentTarget)) void add();
        }}
      >
        <Fieldset
          className={inDrawer ? form.inDrawer : form.group}
          legend={props.title}
          legendLook={inDrawer || props.titledByPanel === true ? "hidden" : "title"}
        >
          <RefusedBoxes.Provider value={(box) => boxError(props.errors, failed, box)}>
            <DrawerChanged value={first.changed}>{props.children}</DrawerChanged>
          </RefusedBoxes.Provider>
          <Refused errors={props.errors} failed={failed} boxes={props.boxes} />
          <CancelOrAdd busy={busy} add={props.words.add} icon={icon} onCancel={onCancel} ask={first.ask} />
        </Fieldset>
      </form>
      {first.question}
      {asking &&
        props.question?.(answered, () => {
          setAsking(false);
        })}
    </>
  );
}
