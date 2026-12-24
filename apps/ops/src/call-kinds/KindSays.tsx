// What a kind of call says: its opening line in both languages and its brief, new ones marked against those calls go by.

import { Panel } from "@maneman/ui/Panel";
import { Segmented } from "@maneman/ui/Segmented";
import { Fragment, type ReactNode } from "react";
import { callKinds as copy } from "../content/call-kinds.ts";
import type { Kind } from "./kinds-api.ts";
import styles from "./kind-screen.module.css";
import { marksOf } from "./marks.ts";

/** A text as its page reads it, the first name by its name. */
const readable = (text: string): string => text.replaceAll("{{1}}", "{first name}");

/** A text with what is new in it marked. What went is told as it is approved. */
function Marked({ before, now }: { before: string; now: string }): ReactNode {
  return marksOf(before, now)
    .filter(({ how }) => how !== "gone")
    .map(({ how, words }, at) => <Fragment key={at}>{how === "new" ? <ins>{words}</ins> : words}</Fragment>);
}

const PARTS = ["opening_en", "opening_hi", "brief"] as const;
const VERSIONS = [
  ["new", copy.versions.new],
  ["now", copy.versions.now],
] as const;

/** Which version the page shows: the draft, or the one on calls now. */
export type Shown = "new" | "now";

export function KindSays(props: { kind: Kind; version: Shown; onVersion: (version: Shown) => void }) {
  const { version, onVersion } = props;
  const { live, draft } = props.kind;
  const before = draft === null ? null : live;
  const shape = (version === "now" ? before : (draft ?? live))?.shape;
  return (
    <Panel
      titleId="says"
      title={copy.says}
      actions={
        before !== null && <Segmented label={copy.version} options={VERSIONS} value={version} onChange={onVersion} />
      }
    >
      <div className={styles.words}>
        {PARTS.map((part) => {
          const text = readable(shape?.[part] ?? "");
          return (
            <div key={part}>
              <h3>{copy.texts[part]}</h3>
              {text === "" ? (
                <p className={styles.quiet}>{copy.notWritten}</p>
              ) : (
                <p lang={part === "opening_hi" ? "hi" : undefined}>
                  {before === null || version === "now" ? (
                    text
                  ) : (
                    <Marked before={readable(before.shape[part])} now={text} />
                  )}
                </p>
              )}
            </div>
          );
        })}
      </div>
    </Panel>
  );
}
