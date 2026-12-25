// What a client's hair profile was (docs/decisions/0397-merging-two-clients.md, its point 12): opened from the profile's
// head in a drawer, each change newest first, when it was made, by whom, and each value from what it was to what it
// became. The profile itself shows only what is true now (./HairProfile.tsx).

import { keptWhole } from "@maneman/web-kit/kept-whole";
import { dayTime } from "@maneman/web-kit/plain-date";
import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { TextButton } from "@maneman/ui/TextLink";
import { Timeline } from "@maneman/ui/Timeline";
import { useAskFocus } from "@maneman/ui/useAskFocus";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { Fragment, useState } from "react";
import type { HairProfileVersion } from "../api.ts";
import { clients, dispatch } from "../content.ts";
import { staffName } from "../lib/who.ts";
import { FIT_GROUPS, valueOf } from "./hair-values.ts";
import { typeLook } from "@maneman/ui/type";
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

const FIT_ROWS = FIT_GROUPS.flatMap((group): readonly Row[] => group.rows);
const isTheirs = (version: HairProfileVersion): boolean => version.recorded_by.kind === "client";

/**
 * What a version of ours changed of the ones before it, newest first. One recorded without the health history says
 * nothing of it, nor do the client's own answers of what they leave out, so each value is set beside the last that did.
 */
function changesOfOurs(version: HairProfileVersion, before: readonly HairProfileVersion[]): readonly Change[] {
  const told = before.filter((each) => each.history !== null);
  const changed = (row: Row, from: readonly HairProfileVersion[]): Change => {
    const last = from.find((each) => !isTheirs(each) || valueOf(row, each) !== clients.unknown);
    return { row, was: valueOf(row, last ?? null), now: valueOf(row, version) };
  };
  return [
    ...FIT_ROWS.map((row) => changed(row, before)),
    ...(version.history === null ? [] : HISTORY_ROWS.map((row) => changed(row, told))),
  ].filter(({ was, now }) => was !== now);
}

/** What the client's own answers added: what no version before held, as two records of theirs may be put together. */
const changesOfTheirs = (version: HairProfileVersion, before: readonly HairProfileVersion[]): readonly Change[] =>
  [...FIT_ROWS, ...HISTORY_ROWS]
    .map((row) => ({ row, was: clients.unknown, now: valueOf(row, version) }))
    .filter(({ row, now }) => now !== clients.unknown && before.every((each) => valueOf(row, each) !== now));

interface Told {
  readonly version: HairProfileVersion;
  readonly changes: readonly Change[];
}

/** Each version and what it changed, newest first; none of the client's own that only repeats what stood before it. */
const toldBy = (versions: readonly HairProfileVersion[]): readonly Told[] =>
  versions
    .map((version, index) => {
      const before = versions.slice(index + 1);
      return { version, changes: (isTheirs(version) ? changesOfTheirs : changesOfOurs)(version, before) };
    })
    .filter(({ version, changes }, index) => changes.length > 0 || !isTheirs(version) || index === versions.length - 1);

/** A version's changes, each value's name beside it; a first value alone, one taken off said so. */
function Changes({ changes }: { changes: readonly Change[] }) {
  if (changes.length === 0) return copy.history.none;
  return (
    <dl className={typeLook("body", styles.changes)}>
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
            items={toldBy(versions).map(({ version, changes }) => ({
              key: version.id,
              when: keptWhole(dayTime(version.recorded_at)),
              who: byWhom(version),
              text: <Changes changes={changes} />,
              tone: isTheirs(version) ? ("theirs" as const) : ("ours" as const),
            }))}
          />
        </FormDrawer>
      )}
    </>
  );
}
