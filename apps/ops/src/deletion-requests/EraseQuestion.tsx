// The question before a person is erased, from their request (./DeletionDecision.tsx) or from their page
// (../clients/Erase.tsx): what goes and what stays, and what ops confirm first. A press with a box still empty erases
// nobody: it marks each one and goes to the first.

import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { Checkbox } from "@maneman/ui/Field";
import { useRef, useState, type ReactNode } from "react";
import { ErasureLists } from "./ErasureLists.tsx";
import shared from "./erasure.module.css";

export function EraseQuestion(props: {
  readonly yes: string;
  readonly body: ReactNode;
  /** What is destroyed and what is kept, where it has not been read already. */
  readonly lists: boolean;
  /** Each tick erasing waits for. */
  readonly checks: readonly string[];
  readonly sending: string;
  /** Null once erased, or why not. */
  readonly onErase: () => Promise<string | null>;
  readonly onCancel: () => void;
  /** What follows a refusal's words: a link to where it is settled. */
  readonly settle?: ReactNode;
}) {
  const { checks } = props;
  const [ticked, setTicked] = useState<readonly string[]>([]);
  const [marked, setMarked] = useState(false);
  const boxes = useRef<HTMLDivElement>(null);
  const isMissing = (check: string) => !ticked.includes(check);
  const erase = () => {
    const missing = checks.some(isMissing);
    setMarked(missing);
    if (!missing) return props.onErase();
    boxes.current?.querySelector<HTMLInputElement>("input:not(:checked)")?.focus();
    return Promise.resolve(null);
  };
  return (
    <ConfirmSheet
      act="client.erase"
      tone="danger"
      yes={props.yes}
      body={props.body}
      sending={props.sending}
      settle={props.settle}
      onYes={erase}
      onNo={props.onCancel}
    >
      {props.lists && <ErasureLists />}
      <div ref={boxes}>
        {checks.map((check) => (
          <Checkbox
            key={check}
            className={shared.checkLine}
            label={check}
            checked={ticked.includes(check)}
            aria-invalid={marked && isMissing(check) ? true : undefined}
            onChange={(event) => {
              const on = event.target.checked;
              setTicked((was) => (on ? [...was, check] : was.filter((each) => each !== check)));
            }}
          />
        ))}
      </div>
    </ConfirmSheet>
  );
}
