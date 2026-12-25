// The tools in the kit, each by its label (docs/decisions/0378-tools-and-kits.md), and their check: once a quarter, or
// when one goes missing, the technician says which they have.

import { focusIfLost } from "@maneman/ui/arrival";
import { Button } from "@maneman/ui/Button";
import { SectionHead } from "@maneman/ui/SectionHead";
import { TextButton } from "@maneman/ui/TextLink";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { plainDate } from "@maneman/web-kit/plain-date";
import { useCallback, useState } from "react";
import { api, type Kit } from "../api.ts";
import { kit as kitCopy } from "../content.ts";
import { ItemName } from "./ItemName.tsx";
import { Done, NotDone, type Problem } from "./NotDone.tsx";
import { strong, typeLook } from "@maneman/ui/type";
import { classes } from "@maneman/ui/classes";
import styles from "./kit.module.css";

const copy = kitCopy.tools;

type Tool = Kit["tools"][number];

/** A tool in the kit: its label, and that it is missing, or in repair. */
function ToolRow({ tool }: { readonly tool: Tool }) {
  return (
    <li className={styles.row}>
      <div>
        <p className={typeLook("secondary", classes(strong, styles.name))}>
          <ItemName name={tool.name} />
        </p>
        {tool.status === "in_repair" && <p className={typeLook("secondary", styles.note)}>{copy.inRepair}</p>}
        {tool.status === "missing" && (
          <p className={typeLook("secondary", classes(strong, styles.out))}>{copy.missing}</p>
        )}
      </div>
      <p className={typeLook("secondary", classes(strong, styles.amount))}>{tool.label}</p>
    </li>
  );
}

/** A tool while its technician checks it: there, unless they mark it missing. */
function CheckedRow(props: { readonly tool: Tool; readonly missing: boolean; readonly onMark: () => void }) {
  const { tool, missing } = props;
  const nameId = `tool-${tool.label}`;
  return (
    <li className={styles.item}>
      <div className={styles.line}>
        <div className={styles.what}>
          <p className={typeLook("secondary", classes(strong, styles.name))} id={nameId}>
            <ItemName name={tool.name} />
          </p>
          <p className={typeLook("secondary", styles.note)}>{tool.label}</p>
        </div>
        <div className={styles.marks}>
          {missing && <p className={typeLook("secondary", classes(strong, styles.out))}>{copy.missing}</p>}
          <TextButton aria-describedby={nameId} onClick={props.onMark}>
            {missing ? kitCopy.arriving.undo : copy.missing}
          </TextButton>
        </div>
      </div>
    </li>
  );
}

function Check(props: {
  readonly tools: readonly Tool[];
  readonly offline: boolean;
  readonly onChecked: (kit: Kit) => void;
  readonly onCancel: () => void;
}) {
  const { tools, offline } = props;
  const [missing, setMissing] = useState<ReadonlySet<string>>(
    () => new Set(tools.filter((tool) => tool.status === "missing").map((tool) => tool.label)),
  );
  const [problem, setProblem] = useState<Problem | null>(null);
  const [busy, once] = useOneAtATime();
  // The list takes the keyboard from the button that opened the check, never the one that ends it.
  const list = useCallback((here: HTMLUListElement | null) => {
    focusIfLost(here, { preventScroll: true });
  }, []);
  const labels = tools.map((tool) => tool.label);
  const gone = labels.filter((label) => missing.has(label));
  const confirm = () =>
    once(async () => {
      const answer = await api.checkTools({ have: labels.filter((label) => !missing.has(label)), missing: gone });
      if (answer.ok) props.onChecked(answer.body);
      else setProblem({ words: kitCopy.notDone, requestId: answer.requestId });
    });
  return (
    <>
      <ul className={styles.list} aria-labelledby="kit-tools" ref={list}>
        {tools.map((tool) => (
          <CheckedRow
            key={tool.label}
            tool={tool}
            missing={missing.has(tool.label)}
            onMark={() => {
              const next = new Set(missing);
              if (!next.delete(tool.label)) next.add(tool.label);
              setMissing(next);
            }}
          />
        ))}
      </ul>
      <NotDone problem={problem} />
      <div className={styles.buttons}>
        <Button
          variant="primary"
          size="action"
          className={styles.pair}
          busy={busy}
          disabled={offline}
          onClick={() => void confirm()}
        >
          {offline ? kitCopy.needsSignal : copy.confirm(labels.length, gone.length)}
        </Button>
        <Button variant="outline" size="action" className={styles.pair} disabled={busy} onClick={props.onCancel}>
          {copy.cancel}
        </Button>
      </div>
    </>
  );
}

export function Tools(props: { readonly kit: Kit; readonly offline: boolean; readonly onKit: (kit: Kit) => void }) {
  const { kit, offline } = props;
  const [checking, setChecking] = useState(false);
  // The button that opens the check takes the keyboard back once it closes.
  const [closed, setClosed] = useState(false);
  const [checked, setChecked] = useState(false);
  if (kit.tools.length === 0) return null;
  // One in repair is not with the technician to find.
  const toCheck = kit.tools.filter((tool) => tool.status !== "in_repair");
  const close = () => {
    setChecking(false);
    setClosed(true);
  };
  return (
    <section className={styles.section} aria-labelledby="kit-tools">
      <SectionHead
        id="kit-tools"
        size="list"
        title={copy.title}
        end={kit.check_by === null ? undefined : copy.checkBy(plainDate(kit.check_by))}
      />
      {checking ? (
        <Check
          tools={toCheck}
          offline={offline}
          onChecked={(fresh) => {
            close();
            setChecked(true);
            props.onKit(fresh);
          }}
          onCancel={close}
        />
      ) : (
        <>
          <ul className={styles.rows}>
            {kit.tools.map((tool) => (
              <ToolRow key={tool.label} tool={tool} />
            ))}
          </ul>
          {checked && <Done words={copy.checked} />}
          {toCheck.length > 0 && (
            <div className={styles.buttons}>
              <Button
                autoFocus={closed}
                variant="outline"
                size="action"
                onClick={() => {
                  setChecking(true);
                  setChecked(false);
                }}
              >
                {copy.check}
              </Button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
