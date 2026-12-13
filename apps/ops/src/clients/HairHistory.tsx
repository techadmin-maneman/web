// What a client's hair profile was (docs/decisions/0397-merging-two-clients.md, its point 10): opened from the profile's
// head in a drawer, each change newest first, when it was made, by whom, and each value from what it was to what it
// became. The profile itself shows only what is true now (./HairProfile.tsx).

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { TextButton } from "@maneman/ui/TextLink";
import { Timeline } from "@maneman/ui/Timeline";
import { useAskFocus } from "@maneman/ui/useAskFocus";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { indiaClock, longDate } from "@maneman/web-kit/dates";
import { Fragment, useState } from "react";
import type { HairProfileVersion } from "../api.ts";
import { clients, dispatch } from "../content.ts";
import { staffName } from "../lib/who.ts";
import { FIT_GROUPS, valueOf } from "./hair-values.ts";
import styles from "./profile.module.css";
import { HISTORY_ROWS, type Row } from "./ProfileBoxes.tsx";

const copy = clients.profile;

/** Who recorded a version: the technician at the visit, the member of staff who corrected it, or the client. */
function byWhom({ recorded_by: who, visit }: HairProfileVersion): string {
  if (who.kind === "client") return copy.byClient;
  if (who.kind === "ops") return copy.byOps(staffName(who.staff));
  const type = visit?.type ?? null;
  return copy.atVisit(who.name ?? copy.unnamed, type === null ? copy.aVisit : dispatch.typeNames[type]);
}

interface Change {
  readonly row: Row;
  /** The gap where it held none. */
  readonly was: string;
  readonly now: string;
}

/**
 * What a version changed of the ones before it, newest first. One recorded without the health history says nothing of
 * it, so what came after is set beside the last that did.
 */
function changesIn(version: HairProfileVersion, before: readonly HairProfileVersion[]): readonly Change[] {
  const fit = FIT_GROUPS.flatMap((group): readonly Row[] => group.rows).map((row) => ({
    row,
    was: valueOf(row, before[0] ?? null),
  }));
  const told = before.find((each) => each.history !== null) ?? null;
  const history = version.history === null ? [] : HISTORY_ROWS.map((row) => ({ row, was: valueOf(row, told) }));
  return [...fit, ...history]
    .map(({ row, was }) => ({ row, was, now: valueOf(row, version) }))
    .filter(({ was, now }) => was !== now);
}

/** A version's changes, each value's name beside it; a first value alone, one taken off said so. */
function Changes({ changes }: { changes: readonly Change[] }) {
  if (changes.length === 0) return copy.history.none;
  return (
    <dl className={styles.changes}>
      {changes.map(({ row, was, now }) => (
        <Fragment key={row}>
          <dt>{copy.rows[row]}</dt>
          <dd>
            {was !== clients.unknown && (
              <>
                <span className={styles.was}>{was}</span>{" "}
                <span className={styles.was} aria-hidden="true">
                  →
                </span>{" "}
                <VisuallyHidden>{copy.history.to} </VisuallyHidden>
              </>
            )}
            {now === clients.unknown ? copy.history.cleared : now}
          </dd>
        </Fragment>
      ))}
    </dl>
  );
}

/** The head's way into the history, and its drawer. */
export function HairHistory({ versions }: { versions: readonly HairProfileVersion[] }) {
  const [open, setOpen] = useState(false);
  const { opener } = useAskFocus(open);
  return (
    <>
      <TextButton
        ref={opener}
        icon={ACTION_ICONS.rotateCcwClock}
        compact
        onClick={() => {
          setOpen(true);
        }}
      >
        {copy.history.title}
      </TextButton>
      {open && (
        <FormDrawer
          title={copy.history.title}
          onClose={() => {
            setOpen(false);
          }}
        >
          <Timeline
            items={versions.map((version, index) => ({
              key: version.id,
              when: copy.history.when(longDate(version.recorded_at), indiaClock(version.recorded_at)),
              who: byWhom(version),
              text: <Changes changes={changesIn(version, versions.slice(index + 1))} />,
              tone: version.recorded_by.kind === "client" ? ("theirs" as const) : ("ours" as const),
            }))}
          />
        </FormDrawer>
      )}
    </>
  );
}
