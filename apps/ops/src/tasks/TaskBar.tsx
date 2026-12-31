// The one bar at the foot of a task's drawer (./TaskDetail.tsx): whose the task is, closing and snoozing it at the left,
// as icons; then the other steps of its kind; and last, in words, its main one, with No in words before it where that
// is a Yes. The part that knows the kind says its steps (./TaskSteps.tsx), the main one last, of those the person may
// take: where the main one is not theirs, the next is. On a phone the icons have a line of their own.

import { ActionBar } from "@maneman/ui/ActionBar";
import { Button, ButtonLink } from "@maneman/ui/Button";
import { RefusedPress } from "@maneman/ui/Refusal";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { createContext, useCallback, useContext, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { OpsButtonLink } from "../frame/Shell.tsx";
import shared from "./tasks.module.css";

/** Null once it is done, else why it was not. */
type Work = () => Promise<string | null>;

/** Something done with a task: sent on the press, opened by it, or a way elsewhere. */
export type Act = {
  /** The same however its words change, so the keyboard stays on it. */
  readonly id: string;
  readonly label: string;
  /** Its own name for a screen reader; else the label, with whose task it is where `isNamed`. */
  readonly said?: string;
  readonly isNamed?: boolean;
  readonly icon: string;
} & (
  | { readonly work: Work; readonly busyLabel?: string }
  | { readonly opens: () => void }
  | { readonly href: string }
  | { readonly to: string }
);

/** One sent on the press. */
type Sent = Extract<Act, { readonly work: Work }>;

const NONE: readonly Act[] = [];

/** A press refused: why, and whose the task was then. */
interface Refusal {
  readonly act: Sent;
  readonly said: string;
  readonly owner: string | null;
}

/** An act as it is drawn: one whose words changed is another. */
const drawnAs = ({ id, label }: Act) => `${id} ${label}`;

interface Presses {
  readonly subject: string;
  readonly left: readonly Act[];
  /** The act on its way, by its id. */
  readonly sending: string | null;
  /** The bar's acts as it is drawn now, told by it. */
  readonly tell: (acts: readonly Act[]) => void;
  readonly send: (act: Sent) => Promise<void>;
  /** Something else is begun: the last press refused is no longer offered again. */
  readonly begin: () => void;
}

const PressesOf = createContext<Presses | null>(null);

/** Round what a task's drawer holds: one press at a time of all its bar has, and which was last refused. */
export function TaskBarPlace(props: {
  readonly subject: string;
  /** Whose the task is: a press refused is said all the same, and not offered again, once it is another's. */
  readonly owner?: string | null;
  readonly left?: readonly Act[];
  readonly children: ReactNode;
}) {
  const { subject, owner = null, left = NONE } = props;
  const [busy, once] = useOneAtATime();
  const [last, setLast] = useState<string | null>(null);
  const [refused, setRefused] = useState<Refusal | null>(null);
  const acts = useRef(NONE);
  const [inBar, setInBar] = useState("");
  const tell = useCallback((now: readonly Act[]) => {
    acts.current = now;
    setInBar(now.map(drawnAs).join("\n"));
  }, []);
  const begin = () => {
    setRefused(null);
  };
  const send = (act: Sent): Promise<void> =>
    once(async () => {
      setLast(act.id);
      begin();
      const said = await act.work();
      if (said !== null) setRefused({ act, said, owner });
    });
  // While the bar still has that act, of a task still whose it was: one taken elsewhere has Hand back in Take's place.
  const isOffered = (was: Refusal) =>
    was.owner === owner && [...left.map(drawnAs), ...inBar.split("\n")].includes(drawnAs(was.act));
  // Sent as the act is now, as a box beside it may have changed.
  const sendAgain = async (was: Refusal) => {
    const now = [...left, ...acts.current].find((act) => drawnAs(act) === drawnAs(was.act));
    if (now !== undefined && "work" in now) await send(now);
  };
  return (
    <PressesOf value={{ subject, left, sending: busy ? last : null, tell, send, begin }}>
      {props.children}
      {refused !== null && (
        <RefusedPress
          row={subject}
          said={refused.said}
          again={isOffered(refused) ? () => void sendAgain(refused) : undefined}
        />
      )}
    </PressesOf>
  );
}

function BarButton({ act, look, presses }: { act: Act; look: "main" | "words" | "icon"; presses: Presses }) {
  const { sending } = presses;
  const icon = look === "icon" ? act.icon : undefined;
  const drawn = {
    variant: look === "main" ? "primary" : "secondary",
    ...(act.said === undefined ? {} : { "aria-label": act.said }),
    children: (
      <>
        {act.label}
        {act.isNamed === true && <VisuallyHidden>{` · ${presses.subject}`}</VisuallyHidden>}
      </>
    ),
  } as const;
  // It would leave the page before what is on its way is answered; a call does not.
  if ("to" in act && sending !== null) return <Button {...drawn} icon={icon} settling />;
  if ("to" in act) return <OpsButtonLink {...drawn} icon={icon} to={act.to} />;
  if ("href" in act) return <ButtonLink {...drawn} icon={icon} href={act.href} />;
  const waits = { busy: sending === act.id, settling: sending !== null && sending !== act.id };
  if ("work" in act) {
    return (
      <Button
        {...drawn}
        {...waits}
        icon={icon}
        busyLabel={act.busyLabel ?? drawn.children}
        onClick={() => void presses.send(act)}
      />
    );
  }
  return (
    <Button
      {...drawn}
      {...waits}
      icon={icon}
      aria-haspopup="dialog"
      onClick={() => {
        presses.begin();
        act.opens();
      }}
    />
  );
}

export function TaskBar({ acts = NONE, no }: { readonly acts?: readonly Act[]; readonly no?: Act | undefined }) {
  const presses = useContext(PressesOf);
  if (presses === null) throw new Error("A task’s bar stands in its drawer.");
  const { left, tell } = presses;
  useLayoutEffect(() => {
    tell(no === undefined ? acts : [no, ...acts]);
  });
  const main = acts.at(-1) ?? no;
  const others = acts.slice(0, -1);
  if (left.length === 0 && main === undefined) return null;
  const icon = (act: Act) => <BarButton key={act.id} act={act} look="icon" presses={presses} />;
  return (
    <ActionBar
      cancel={
        left.length + others.length > 0 && (
          <span className={shared.icons}>
            <span className={shared.ownerActs}>{left.map(icon)}</span>
            {others.map(icon)}
          </span>
        )
      }
      second={no !== undefined && no !== main && <BarButton act={no} look="words" presses={presses} />}
    >
      {main !== undefined && <BarButton key={main.id} act={main} look="main" presses={presses} />}
    </ActionBar>
  );
}
