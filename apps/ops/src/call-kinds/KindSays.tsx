// What a kind of call says: its opening line in both languages and its brief, new ones marked against those approved.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { typeLook } from "@maneman/ui/type";
import { RowButton } from "@maneman/ui/Button";
import { Panel } from "@maneman/ui/Panel";
import { Segmented } from "@maneman/ui/Segmented";
import { Fragment, type ReactNode } from "react";
import { callKinds as copy } from "../content/call-kinds.ts";
import { isOnCalls } from "./agent-state.ts";
import { readable } from "./changed-lines.ts";
import type { Kind } from "./kinds-api.ts";
import styles from "./kind-screen.module.css";
import { marksOf } from "./marks.ts";

/** A text with what is new in it marked. What went is told as it is approved. */
function Marked({ before, now }: { before: string; now: string }): ReactNode {
  return marksOf(before, now)
    .filter(({ how }) => how !== "gone")
    .map(({ how, words }, at) => <Fragment key={at}>{how === "new" ? <ins>{words}</ins> : words}</Fragment>);
}

const PARTS = ["opening_en", "opening_hi", "brief"] as const;
/** Which version the page shows: the draft, or the one approved. */
export type Shown = "new" | "now";

interface Props {
  readonly kind: Kind;
  readonly version: Shown;
  readonly onVersion: (version: Shown) => void;
  /** Opens a text to be changed; null where it may not be. */
  readonly onEdit: ((part: (typeof PARTS)[number]) => void) | null;
}

export function KindSays(props: Props) {
  const { version, onVersion, onEdit } = props;
  const { live, draft } = props.kind;
  const before = draft === null ? null : live;
  const shape = (version === "now" ? before : (draft ?? live))?.shape;
  return (
    <Panel
      titleId="says"
      title={copy.says}
      actions={
        before !== null && (
          <Segmented
            label={copy.version}
            options={[
              ["new", copy.versions.new],
              ["now", isOnCalls(props.kind) ? copy.versions.now : copy.versions.approved],
            ]}
            value={version}
            onChange={onVersion}
          />
        )
      }
    >
      <div className={styles.words}>
        {PARTS.map((part) => {
          const text = readable(shape?.[part] ?? "");
          return (
            <div key={part} className={styles.word}>
              <div>
                <h3 className={typeLook("secondary")}>{copy.texts[part]}</h3>
                {text === "" ? (
                  <p className={typeLook("body")}>
                    <span className={typeLook("secondary")}>{copy.notWritten}</span>
                  </p>
                ) : (
                  <p className={typeLook("body")} lang={part === "opening_hi" ? "hi" : undefined}>
                    {before === null || version === "now" ? (
                      text
                    ) : (
                      <Marked before={readable(before.shape[part])} now={text} />
                    )}
                  </p>
                )}
              </div>
              {onEdit !== null && (
                <RowButton
                  icon={ACTION_ICONS.pencil}
                  aria-label={copy.changeLabel(copy.texts[part])}
                  onClick={() => {
                    onEdit(part);
                  }}
                >
                  {copy.change}
                </RowButton>
              )}
            </div>
          );
        })}
      </div>
    </Panel>
  );
}
