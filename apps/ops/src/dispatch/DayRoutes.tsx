// A day on the road, opened from a column's head (ADR 0120): the map of each technician's route in their colour, and
// beneath it each one's visits in order, the drive to each under it, a drive longer than the gap called out.

import { Drawer } from "@maneman/ui/Drawer";
import { Photo } from "@maneman/ui/Photo";
import { PanelFailed } from "@maneman/ui/States";
import { Timeline } from "@maneman/ui/Timeline";
import { clockOf } from "@maneman/web-kit/dates";
import { plainDay } from "@maneman/web-kit/plain-date";
import { useEffect, useState } from "react";
import { type DispatchDay } from "../api.ts";
import { dispatch } from "../content.ts";
import { typeLook } from "@maneman/ui/type";
import { states } from "@maneman/ui/words";
import shared from "./dispatch.module.css";
import styles from "./day-routes.module.css";
import { dispatchApi } from "./dispatch-api.ts";

type Loaded =
  | { readonly state: "loading" }
  | { readonly state: "failed" }
  | { readonly state: "loaded"; readonly day: DispatchDay };

type Technician = DispatchDay["technicians"][number];

/** Whether the day has a picture: drive times are on, and a visit of someone on the road has a pin to draw. */
const hasMap = (day: DispatchDay): boolean =>
  day.drive_times !== "off" && day.technicians.some(({ stops }) => stops.some((stop) => stop.located));

/** The map of each technician's route, in its own room from the first, so nothing beneath it moves as it comes. */
function DayMap({ date, city }: { date: string; city: string | null }) {
  /** Its address once the API has answered, null where it did not come. */
  const [answered, setAnswered] = useState<{ readonly url: string | null } | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    let made: string | null = null;
    void dispatchApi.dayMap(date, city).then((answer) => {
      if (!current) return;
      made = answer.ok ? URL.createObjectURL(answer.body) : null;
      setAnswered({ url: made });
    });
    return () => {
      current = false;
      if (made !== null) URL.revokeObjectURL(made);
    };
  }, [date, city, attempt]);
  return (
    <div className={styles.map}>
      <Photo
        src={answered?.url ?? null}
        failed={answered?.url === null}
        failedWords={`${states.failed} ${states.retry}.`}
        alt={dispatch.routes.mapAlt(plainDay(date))}
        shape="own"
        onRetry={() => {
          setAnswered(null);
          setAttempt((was) => was + 1);
        }}
      />
    </div>
  );
}

/** Where the visit is, its kind and whose it is: "Sec 45 · service · Rohit M.". */
const whatOf = ({ sector, type, client }: Technician["stops"][number]): string =>
  [sector, type === null ? null : dispatch.types[type], client].filter((part) => typeof part === "string").join(" · ");

/** Under a stop: that it has no pin to draw, and the drive to it, where there are either. */
function underStop(stop: Technician["stops"][number], leg: Technician["legs"][number] | undefined) {
  const noPin = stop.located ? null : dispatch.routes.noPin;
  if (leg === undefined) return noPin === null ? {} : { text: noPin };
  return {
    text: (
      <>
        {noPin !== null && `${noPin} · `}
        <DriveTo leg={leg} />
      </>
    ),
  };
}

/** The drive to a stop from the one before, said as too long where the gap before it is shorter. */
function DriveTo({ leg }: { leg: Technician["legs"][number] }) {
  const copy = dispatch.routes;
  if (leg.fits) return copy.drive(leg.minutes, leg.km);
  return <span className={shared.dayVisitTight}>{copy.tight(leg.minutes, leg.gap_minutes)}</span>;
}

function TechnicianRoute({ technician }: { technician: Technician }) {
  return (
    <section>
      <h3 className={typeLook("body", styles.name)}>
        {/* Its colour as the map draws it, by an SVG's fill: the policy allows no inline style. */}
        <svg className={styles.swatch} viewBox="0 0 10 10" width="8" height="8" aria-hidden="true">
          <circle cx="5" cy="5" r="5" fill={`#${technician.colour}`} />
        </svg>
        {technician.name}
      </h3>
      <Timeline
        items={technician.stops.map((stop) => {
          const leg = technician.legs.find((each) => each.to === stop.appointment_id);
          return {
            key: stop.appointment_id,
            when: clockOf(stop.starts_at),
            who: whatOf(stop),
            ...underStop(stop, leg),
          };
        })}
      />
    </section>
  );
}

export function DayRoutes({ date, city, onClose }: { date: string; city: string | null; onClose: () => void }) {
  const copy = dispatch.routes;
  const [loaded, setLoaded] = useState<Loaded>({ state: "loading" });
  const [attempt, setAttempt] = useState(0);
  const day = plainDay(date);

  useEffect(() => {
    let current = true;
    void dispatchApi.dispatchDay(date, city).then((answer) => {
      if (current) setLoaded(answer.ok ? { state: "loaded", day: answer.body } : { state: "failed" });
    });
    return () => {
      current = false;
    };
  }, [date, city, attempt]);

  return (
    <Drawer titleId="day-routes-title" title={copy.title(day)} onClose={onClose}>
      {loaded.state === "loading" && <p className={typeLook("body", shared.untoldLine)}>{copy.loading}</p>}
      {loaded.state === "failed" && (
        <PanelFailed
          onRetry={() => {
            setLoaded({ state: "loading" });
            setAttempt((was) => was + 1);
          }}
          requestId={null}
        />
      )}
      {loaded.state === "loaded" && (
        <div className={styles.routes}>
          {hasMap(loaded.day) && <DayMap date={date} city={city} />}
          {loaded.day.drive_times !== "shown" && (
            <p className={typeLook("body", shared.untoldLine)}>{copy.driveTimes[loaded.day.drive_times]}</p>
          )}
          {loaded.day.technicians.length === 0 && <p className={typeLook("body", shared.untoldLine)}>{copy.none}</p>}
          {loaded.day.technicians.map((technician) => (
            <TechnicianRoute key={technician.technician_id} technician={technician} />
          ))}
        </div>
      )}
    </Drawer>
  );
}
