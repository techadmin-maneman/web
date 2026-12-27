// A call's score beside what was said: what it lost points on first, each with why, the rest folded beneath, and what
// may be done about it. Each line, and the rules it broke, is changed in the drawer its pencil opens.

import { VERBS } from "@maneman/brand/action-icons";
import { Button, RowButton } from "@maneman/ui/Button";
import { Disclosure } from "@maneman/ui/Disclosure";
import { Panel } from "@maneman/ui/Panel";
import { textLinkLook } from "@maneman/ui/TextLink";
import { Toast } from "@maneman/ui/Toast";
import { classes } from "@maneman/ui/classes";
import { strong, typeLook } from "@maneman/ui/type";
import { apiNow } from "@maneman/web-kit/clock";
import { todayInIndia } from "@maneman/web-kit/dates";
import { createContext, useContext, useState, type ReactNode } from "react";
import { calls } from "../content/calls.ts";
import { OpsLink } from "../frame/Shell.tsx";
import { useAccess } from "../lib/access.ts";
import { focusHead } from "../lib/focus-head.ts";
import { useSaid } from "../lib/said.ts";
import { staffFirstName } from "../lib/who.ts";
import { kindPath } from "../route.ts";
import { AddToLibrary } from "./AddToLibrary.tsx";
import type { Call, Line, LineAnswer } from "./calls-api.ts";
import { KeepCaller } from "./KeepCaller.tsx";
import { NoteDrawer } from "./NoteDrawer.tsx";
import { LineDrawer, RulesDrawer } from "./ReviewDrawers.tsx";
import type { Since } from "./reviewing.ts";
import styles from "./call-screen.module.css";

const copy = calls.page;

type Open = { readonly what: "line"; readonly key: string } | { readonly what: "rules" | "library" | "keep" | "note" };

const isBad = (answer: LineAnswer): boolean => answer === "no" || answer === "partly";

function Total({ call }: { readonly call: Call }) {
  const { score, first_score: first, reviewed, standing, unscored } = call;
  const small = typeLook("secondary", styles.quiet);
  const beside =
    first !== null && first !== score
      ? `${copy.of}, ${copy.was(String(first))}`
      : `${copy.of}. ${copy.low(call.low_below)}`;
  return (
    <>
      <p className={styles.total}>
        {score === null ? (
          <>
            <span className={typeLook("section")}>{calls.notScored}</span>
            {unscored !== null && <span className={small}>{copy.unscored[unscored]}</span>}
          </>
        ) : (
          <>
            <span
              className={typeLook("figure", standing === "low" || standing === "rule_broken" ? styles.bad : undefined)}
            >
              {score}
            </span>
            <span className={small}>{beside}</span>
          </>
        )}
      </p>
      {reviewed !== null && (
        <p className={small}>{copy.reviewedBy(staffFirstName(reviewed.by), reviewed.at, todayInIndia(apiNow()))}</p>
      )}
    </>
  );
}

/** The call is being agreed with: what opens a drawer waits for the answer. */
const Settling = createContext(false);

function Pencil({ of, onClick }: { readonly of: string; readonly onClick: () => void }) {
  const settling = useContext(Settling);
  return (
    <RowButton icon={VERBS.change} aria-label={copy.changeLabel(of)} settling={settling} onClick={onClick}>
      {copy.change}
    </RowButton>
  );
}

/** How a line, or a rule, stands: in red where it lost by it, and beside what it was where somebody changed it. */
function Stands(props: {
  readonly now: string;
  readonly was: string | null;
  readonly bad: boolean;
  readonly why: string | null;
}) {
  const { now, was, bad, why } = props;
  const ends = why === null ? "" : ` ${why}`;
  return (
    <p className={typeLook("body")}>
      <span className={classes(strong, bad && styles.bad)}>{now}</span>
      {was === null ? `.${ends}` : <span className={styles.quiet}>{`, ${copy.was(was)}.${ends}`}</span>}
    </p>
  );
}

interface Changes {
  /** Null for whoever may only look. */
  readonly onOpen: ((open: Open) => void) | null;
}

function Lost({ title, pencil, children }: { title: string; pencil: ReactNode; children?: ReactNode }) {
  return (
    <div className={styles.line}>
      <h3 className={typeLook("body", strong)}>{title}</h3>
      {pencil}
      {children}
    </div>
  );
}

function LostLine({ line, onOpen }: Changes & { readonly line: Line }) {
  const { key, question, answer, first, why, change } = line;
  // Changed back, it stands as it was first answered, for the reason given then where they gave none of their own.
  const isBack = answer === first;
  return (
    <Lost
      title={question}
      pencil={
        onOpen !== null && (
          <Pencil
            of={question}
            onClick={() => {
              onOpen({ what: "line", key });
            }}
          />
        )
      }
    >
      <Stands
        now={copy.answers[answer]}
        was={isBack ? null : copy.answers[first]}
        bad={isBad(answer)}
        why={isBack ? (change?.said ?? why) : (change?.said ?? null)}
      />
    </Lost>
  );
}

function LostRule({ rule, onOpen }: Changes & { readonly rule: Call["never"][number] }) {
  const { rule: name, broken, first, why } = rule;
  return (
    <Lost
      title={broken ? copy.rule(name) : name}
      pencil={
        onOpen !== null && (
          <Pencil
            of={name}
            onClick={() => {
              onOpen({ what: "rules" });
            }}
          />
        )
      }
    >
      {broken === first ? (
        why !== null && <p className={typeLook("body")}>{why}</p>
      ) : (
        <Stands
          now={broken ? copy.broken : copy.notBroken}
          was={first ? copy.broken : copy.notBroken}
          bad={broken}
          why={null}
        />
      )}
    </Lost>
  );
}

function Row({ name, value, pencil }: { readonly name: string; readonly value: string; readonly pencil: ReactNode }) {
  return (
    <div className={styles.row}>
      <span className={typeLook("body")}>{name}</span>
      <span className={typeLook("body")}>{value}</span>
      {pencil}
    </div>
  );
}

/** What cost it nothing: the lines it passed, those nobody could tell, and the rules where it broke none. */
function Rest({ call, lines, onOpen }: Changes & { readonly call: Call; readonly lines: readonly Line[] }) {
  const hasRules = call.never.length > 0 && call.never.every(({ broken, first }) => !broken && !first);
  if (lines.length === 0 && !hasRules) return null;
  const passed = lines.filter(({ answer }) => answer === "yes").length;
  return (
    <Disclosure className={styles.rest} summary={copy.rest(passed, lines.length - passed)} open={call.score === null}>
      {lines.map(({ key, question, answer }) => (
        <Row
          key={key}
          name={question}
          value={copy.answers[answer]}
          pencil={
            onOpen !== null && (
              <Pencil
                of={question}
                onClick={() => {
                  onOpen({ what: "line", key });
                }}
              />
            )
          }
        />
      ))}
      {hasRules && (
        <Row
          name={copy.rules}
          value={copy.noneBroken}
          pencil={
            onOpen !== null && (
              <Pencil
                of={copy.rules}
                onClick={() => {
                  onOpen({ what: "rules" });
                }}
              />
            )
          }
        />
      )}
    </Disclosure>
  );
}

function Notes({ notes }: Pick<Call, "notes">) {
  if (notes.length === 0) return null;
  const today = todayInIndia(apiNow());
  return (
    <ul className={styles.notes}>
      {notes.map(({ note, by, at }) => (
        <li key={`${at} ${by} ${note}`}>
          <p className={typeLook("body")}>{note}</p>
          <p className={typeLook("secondary", styles.quiet)}>{copy.noteBy(staffFirstName(by), at, today)}</p>
        </li>
      ))}
    </ul>
  );
}

/** What may be done about it: its kind's words mended, the library added to, a caller kept, a note left. */
function Acts({ call, onOpen }: { readonly call: Call; readonly onOpen: (open: Open) => void }) {
  const { mayCall } = useAccess();
  const settling = useContext(Settling);
  const acts = [
    ...(mayCall("POST /api/library") ? [["library", copy.library] as const] : []),
    ["keep", copy.keep.title] as const,
    ["note", copy.note.title] as const,
  ];
  return (
    <div className={styles.acts}>
      {mayCall("GET /api/call-kinds") && (
        <span>
          <OpsLink className={textLinkLook({ compact: true })} to={kindPath(call.kind_id)}>
            {copy.brief}
          </OpsLink>
        </span>
      )}
      {acts.map(([what, words]) => (
        <Button
          key={what}
          variant="secondary"
          size="small"
          words
          settling={settling}
          onClick={() => {
            onOpen({ what });
          }}
        >
          {words}
        </Button>
      ))}
    </div>
  );
}

export function ScorePanel(props: {
  readonly call: Call;
  readonly onCall: (call: Call) => void;
  /**
   * What others said of the call while a note was written; null as a drawer opens, as what came of the press before is
   * not true of what is saved next.
   */
  readonly onSince: (since: Since | null) => void;
  /** Somebody else was first where a line or the rules were saved. */
  readonly onFirst: (since: Since) => void;
  readonly settling: boolean;
}) {
  const { call, onCall } = props;
  const [open, setOpen] = useState<Open | null>(null);
  const [said, say] = useSaid();
  const onOpen = call.mine
    ? (next: Open) => {
        props.onSince(null);
        setOpen(next);
      }
    : null;
  const drawer = {
    call,
    onCall,
    onClose: () => {
      setOpen(null);
      focusHead();
    },
  };
  // What somebody changed stays beside what was lost, whatever the two answers are.
  const isShown = ({ answer, change }: Line) => isBad(answer) || change !== null;
  const line = open?.what === "line" ? call.lines.find(({ key }) => key === open.key) : undefined;
  return (
    <Panel titleId="call-score" title={copy.score}>
      <Settling value={props.settling}>
        <div className={styles.lines}>
          <Total call={call} />
          {call.never
            .filter(({ broken, first }) => broken || first)
            .map((rule) => (
              <LostRule key={rule.rule} rule={rule} onOpen={onOpen} />
            ))}
          {call.lines.filter(isShown).map((each) => (
            <LostLine key={each.key} line={each} onOpen={onOpen} />
          ))}
          <Rest call={call} lines={call.lines.filter((each) => !isShown(each))} onOpen={onOpen} />
          <Notes notes={call.notes} />
          {onOpen !== null && <Acts call={call} onOpen={onOpen} />}
        </div>
      </Settling>
      {line !== undefined && <LineDrawer {...drawer} onFirst={props.onFirst} line={line} />}
      {open?.what === "rules" && <RulesDrawer {...drawer} onFirst={props.onFirst} />}
      {open?.what === "note" && <NoteDrawer {...drawer} onSince={props.onSince} />}
      {open?.what === "keep" && (
        <KeepCaller
          {...drawer}
          onKept={() => {
            say(copy.keep.done);
          }}
        />
      )}
      {open?.what === "library" && (
        <AddToLibrary
          onAdded={() => {
            say(copy.added);
          }}
          onClose={drawer.onClose}
        />
      )}
      {said !== null && <Toast key={said.nth}>{said.words}</Toast>}
    </Panel>
  );
}
