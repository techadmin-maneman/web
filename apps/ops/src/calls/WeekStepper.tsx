// The week shown, and the ones either side: never one to come.

import { keepAddress } from "@maneman/ui/page-address";
import { useLoad, type Answered } from "@maneman/ui/useLoad";
import { apiNow } from "@maneman/web-kit/clock";
import { addDays, todayInIndia, weekStart } from "@maneman/web-kit/dates";
import { useCallback, useState } from "react";
import { callWeeks as copy } from "../content/call-weeks.ts";
import { PageActions } from "../frame/PageHead.tsx";
import { useIsPhone } from "../lib/media.ts";
import { Either, Place } from "./Either.tsx";

const isDay = (asked: string): boolean =>
  /^\d{4}-\d{2}-\d{2}$/.test(asked) && !Number.isNaN(Date.parse(`${asked}T00:00:00Z`));

/** The week the address asks for, "?week=2026-12-14", null for the last one over; and what turns to another. */
export function useWeekAsked() {
  const [week, setWeek] = useState<string | null>(() => {
    const asked = new URLSearchParams(window.location.search).get("week");
    return asked !== null && isDay(asked) ? asked : null;
  });
  const turnTo = (monday: string) => {
    keepAddress(`${window.location.pathname}?week=${monday}`);
    setWeek(monday);
  };
  return [week, turnTo] as const;
}

/** The Monday of a week, and of the one we are in. */
interface WeekShown {
  readonly week: string;
  readonly this_week: string;
}
/** The week asked for as the API will have it (src/routes/ops/call-weeks.ts), before it answers and where it does not. */
function weekOf(asked: string | null): WeekShown {
  const now = weekStart(todayInIndia(apiNow()));
  const week = asked === null ? addDays(now, -7) : weekStart(asked);
  return { week: week > now ? now : week, this_week: now };
}

/**
 * The read of a week, with the week its arrows go by: the one asked for, so it keeps its place and a second press goes on
 * from the first. `value` is what was read, null while that is of a week turned away from.
 */
export function useWeekOf<T extends WeekShown>(read: () => Promise<Answered<T>>, asked: string | null, key?: string) {
  const [loaded, retry] = useLoad(
    useCallback(async () => {
      const answer = await read();
      return answer.ok ? { ...answer, body: { asked, of: answer.body } } : answer;
    }, [read, asked]),
    key,
  );
  const last = loaded.state === "loaded" ? loaded.value : null;
  const value = last?.asked === asked ? last.of : null;
  const { week, this_week: thisWeek } = value ?? weekOf(asked);
  return { loaded, retry, last: last?.of ?? null, value, week, thisWeek };
}

interface Turning {
  readonly week: string;
  readonly thisWeek: string;
  readonly onWeek: (monday: string) => void;
}

/** The stepper where the page has it: beside the title, and on a phone, whose title needs that line, above the page. */
export function WeekTurn(props: Turning) {
  const phone = useIsPhone();
  if (phone) return <WeekStepper {...props} />;
  return (
    <PageActions>
      <WeekStepper {...props} />
    </PageActions>
  );
}

export function WeekStepper(props: Turning) {
  const { week, thisWeek, onWeek } = props;
  return (
    <Either
      before={{
        label: copy.previous,
        go: () => {
          onWeek(addDays(week, -7));
        },
      }}
      after={{
        label: copy.next,
        go:
          week >= thisWeek
            ? null
            : () => {
                onWeek(addDays(week, 7));
              },
      }}
    >
      <Place>{copy.week(week, week === thisWeek)}</Place>
    </Either>
  );
}
