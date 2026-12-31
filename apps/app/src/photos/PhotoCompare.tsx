// Photos' before and after, at the top of the page once two visits have photographs (design/client-redesign, the
// photos screen): the two visits picked, one angle of both either side of the shared slider's divider
// (@maneman/ui/Compare), which follows the finger and the keyboard, and the angles to choose from. Changing the angle
// cross-fades both sides together. It opens on the first visit with photographs against the latest.

import { ToggleButton } from "@maneman/ui/ToggleButton";
import { ToggleGroup } from "@maneman/ui/ToggleGroup";
import { ChoiceOptions, Select } from "@maneman/ui/Field";
import { classes } from "@maneman/ui/classes";
import { Compare, COMPARE_BEFORE } from "@maneman/ui/Compare";
import { CLIENT_ICONS } from "@maneman/brand/icons";
import { Icon } from "@maneman/ui/Icon";
import { ARRIVE } from "@maneman/ui/motion";
import { Photo } from "@maneman/ui/Photo";
import { PhotoLabel } from "@maneman/ui/PhotoLabel";
import { fullDate } from "@maneman/web-kit/dates";
import { plainDay } from "@maneman/web-kit/plain-date";
import { useEffect, useState } from "react";
import type { Angle, PhotoTimeline } from "../api.ts";
import { photos, VISIT_TYPES } from "../content.ts";
import { usage } from "../lib/usage.ts";
import { ANGLES, shownPhase } from "./PhotoRow.tsx";
import type { Relink } from "./relink.ts";
import { typeLook } from "@maneman/ui/type";
import styles from "./compare.module.css";

type Visit = PhotoTimeline["visits"][number];
/** How long the angles cross-fade: the house's quick 160 ms (tokens.css, --duration-quick). */
const FADE_MS = 160;

const photoOf = (visit: Visit, angle: Angle) =>
  visit.photos[shownPhase(visit.photos)].find((link) => link.angle === angle);

function Picker(props: { label: string; visits: readonly Visit[]; chosen: Visit; onChoose: (visit: Visit) => void }) {
  return (
    <Select
      look="card"
      label={props.label}
      shown={fullDate(props.chosen.date)}
      value={props.chosen.visit_id}
      onChange={(event) => {
        const visit = props.visits.find((each) => each.visit_id === event.target.value);
        if (visit !== undefined) props.onChoose(visit);
      }}
    >
      <ChoiceOptions choices={props.visits.map((visit) => [visit.visit_id, fullDate(visit.date)])} />
    </Select>
  );
}

/** A side's tag: a first fit by that name, which is where a client's story starts; any other visit by its day. */
const tagOf = (visit: Visit) => (visit.type === "first_fit" ? VISIT_TYPES.first_fit : plainDay(visit.date));

/** Both sides of one angle; the earlier is cut at the divider. */
function Sides(props: { from: Visit; to: Visit; angle: Angle; className?: string; onFailed: () => void }) {
  const { from, to, angle, className } = props;
  const side = (visit: Visit, which: string) => {
    const link = photoOf(visit, angle);
    const date = fullDate(visit.date);
    return (
      <div className={which}>
        {link !== undefined && (
          <Photo
            key={`${visit.visit_id} ${shownPhase(visit.photos)}`}
            src={link.url}
            read={link}
            alt={photos.alt(photos.angles[angle], shownPhase(visit.photos), date)}
            shape="own"
            corner="none"
            failedWords={photos.largeFailed}
            onFailed={props.onFailed}
          />
        )}
        <PhotoLabel at={which === styles.later ? "end" : "start"} foot>
          {tagOf(visit)}
        </PhotoLabel>
      </div>
    );
  };
  return (
    <div className={classes(styles.sides, className)}>
      {side(to, styles.later ?? "")}
      {side(from, classes(styles.earlier, COMPARE_BEFORE))}
    </div>
  );
}

/** The angles beside the one shown load now, so a change of angle fades between two photographs. */
function useBesideLoaded(from: Visit, to: Visit, angle: Angle): void {
  useEffect(() => {
    const at = ANGLES.indexOf(angle);
    const beside = [ANGLES[at - 1], ANGLES[at + 1]].filter((each) => each !== undefined);
    for (const visit of [from, to]) {
      for (const each of beside) {
        const link = photoOf(visit, each);
        if (link !== undefined) new Image().src = link.url;
      }
    }
  }, [from, to, angle]);
}

/** The two visits compared, picked by ID, so the visits read again with fresh links stand in for the ones first shown. */
function usePicked(visits: readonly Visit[], earliest: Visit, latest: Visit) {
  const [fromId, setFromId] = useState(earliest.visit_id);
  const [toId, setToId] = useState(latest.visit_id);
  return {
    from: visits.find((visit) => visit.visit_id === fromId) ?? earliest,
    to: visits.find((visit) => visit.visit_id === toId) ?? latest,
    pickFrom: (visit: Visit) => {
      setFromId(visit.visit_id);
    },
    pickTo: (visit: Visit) => {
      setToId(visit.visit_id);
    },
  };
}

/** The angle shown, and the one fading out for the quick moment after a change. */
function useAngle() {
  const [angle, setAngle] = useState<Angle>("front");
  const [leaving, setLeaving] = useState<Angle | null>(null);
  useEffect(() => {
    if (leaving === null) return;
    const timer = window.setTimeout(() => {
      setLeaving(null);
    }, FADE_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [leaving, angle]);
  const choose = (each: Angle) => {
    if (each === angle) return;
    setLeaving(angle);
    setAngle(each);
  };
  return { angle, leaving, choose };
}

/** `visits` newest first; with fewer than two, nothing. */
export function PhotoCompare(props: { visits: readonly Visit[]; relink: Relink }) {
  // The latest visit, and the first with photographs.
  const [latest, earliest] = [props.visits[0], props.visits.at(-1)];
  if (latest === undefined || earliest === undefined || latest === earliest) return null;
  return <Both visits={props.visits} earliest={earliest} latest={latest} relink={props.relink} />;
}

function Both(props: { visits: readonly Visit[]; earliest: Visit; latest: Visit; relink: Relink }) {
  const { relink } = props;
  const { from, to, pickFrom, pickTo } = usePicked(props.visits, props.earliest, props.latest);
  const { angle, leaving, choose } = useAngle();
  useBesideLoaded(from, to, angle);
  useEffect(() => {
    usage({ name: "before_after_opened" });
  }, []);
  // The pickers list the visits in time order.
  const inOrder = [...props.visits].reverse();
  return (
    <section className={styles.compare} aria-label={photos.compare}>
      <div className={styles.pickers}>
        <Picker label={photos.from} visits={inOrder} chosen={from} onChoose={pickFrom} />
        <Picker label={photos.to} visits={inOrder} chosen={to} onChoose={pickTo} />
      </div>
      <Compare
        className={styles.stage}
        label={photos.divider}
        // What the number means: how much of each visit is showing, and which is which.
        valueText={(at) => photos.dividerAt(at, fullDate(from.date), fullDate(to.date))}
      >
        {/* One list by angle, so the one leaving is the same photographs, and never waits afresh as it goes. */}
        {[leaving, angle].map(
          (each) =>
            each !== null && (
              <Sides
                key={each}
                from={from}
                to={to}
                angle={each}
                className={each === angle ? ARRIVE : ""}
                onFailed={relink.failed}
              />
            ),
        )}
      </Compare>
      <ToggleGroup className={styles.angles} label={photos.angle}>
        {ANGLES.map((each) => (
          <ToggleButton
            pressed={each === angle}
            key={each}
            onClick={() => {
              choose(each);
            }}
          >
            {photos.angles[each]}
          </ToggleButton>
        ))}
      </ToggleGroup>
      <p className={typeLook("caption", styles.private)}>
        <Icon d={CLIENT_ICONS.lock} size="sm" />
        {photos.private}
      </p>
    </section>
  );
}
