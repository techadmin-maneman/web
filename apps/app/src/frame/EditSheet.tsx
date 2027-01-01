// The one sheet the app's forms open in: the boxes, today's value beneath them where there is one, and at its foot Cancel
// at the left and the act at the right, with what went wrong above the two. What is typed is not lost to a stray tap or
// drag; the cross, Cancel, Escape and a phone's Back close it. While its answer is on its way nothing does.
//
//   <EditSheet title={copy.title} saveLabel={copy.save} onSave={needs.press(save)} {...{ busy, problem, onClose }}>
//     <Field label={copy.field} error={needs.at("field")}>...</Field>
//   </EditSheet>

import { ActionBar } from "@maneman/ui/ActionBar";
import { Button } from "@maneman/ui/Button";
import { Refusal } from "@maneman/ui/Refusal";
import { Sheet } from "@maneman/ui/Sheet";
import { typeLook } from "@maneman/ui/type";
import { EDITING } from "@maneman/ui/words";
import { useId, useLayoutEffect, useRef, useState, type ReactNode, type SyntheticEvent } from "react";
import { booking } from "../content.ts";
import styles from "./edit-sheet.module.css";

/** The form of a sheet's boxes, which its Save submits: the sheet's own, or that of a step drawn in it. */
export function SheetForm(props: {
  readonly id: string;
  readonly onSave: ((event: SyntheticEvent) => void) | undefined;
  readonly children: ReactNode;
}) {
  return (
    <form id={props.id} className={styles.form} noValidate onSubmit={props.onSave}>
      {props.children}
    </form>
  );
}

export function EditSheet(props: {
  readonly title: string;
  /** What the one box changes, as it stands. */
  readonly now?: string;
  readonly saveLabel: string;
  readonly cancelLabel?: string;
  readonly busy: boolean;
  /** Why it did not go: its words, or a refusal with a way on. */
  readonly problem: ReactNode;
  /** The submit of the form the sheet draws. */
  readonly onSave?: (event: SyntheticEvent) => void;
  /** Or the id of the form its children draw, with a submit of its own. */
  readonly form?: string;
  /** Where this is a further step: Back at its head, and a phone's Back. */
  readonly onBack?: (() => void) | undefined;
  /** Which step this is, where one further step can give way to another. */
  readonly step?: string | undefined;
  readonly onClose: () => void;
  readonly children: ReactNode;
}) {
  const { busy, problem, onBack } = props;
  const ownForm = useId();
  const body = useRef<HTMLDivElement>(null);
  const [isTyped, setIsTyped] = useState(false);
  const isFurther = onBack !== undefined;
  // After the sheet has opened, which takes the keyboard itself; and as each step comes.
  useLayoutEffect(() => {
    body.current?.querySelector<HTMLElement>("input, textarea")?.focus();
  }, [isFurther, props.step]);
  return (
    <Sheet
      title={props.title}
      closeLabel={booking.close}
      busy={busy}
      held={busy}
      outsideTapCloses={!isTyped}
      onBack={onBack}
      onClose={props.onClose}
      foot={
        <div className={styles.foot}>
          {typeof problem === "string" ? <Refusal said={problem} /> : problem}
          <ActionBar
            cancel={
              <Button variant="secondary" size="action" inPair settling={busy} onClick={props.onClose}>
                {props.cancelLabel ?? EDITING.cancel}
              </Button>
            }
          >
            <Button variant="primary" size="action" inPair type="submit" form={props.form ?? ownForm} busy={busy}>
              {props.saveLabel}
            </Button>
          </ActionBar>
        </div>
      }
    >
      <div
        ref={body}
        onInput={() => {
          setIsTyped(true);
        }}
      >
        {props.form === undefined ? (
          <SheetForm id={ownForm} onSave={props.onSave}>
            {props.children}
          </SheetForm>
        ) : (
          props.children
        )}
        {props.now !== undefined && (
          <p className={typeLook("secondary", styles.now)}>
            {EDITING.now} {props.now}
          </p>
        )}
      </div>
    </Sheet>
  );
}
