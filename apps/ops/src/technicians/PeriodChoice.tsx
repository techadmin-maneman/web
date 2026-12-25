// Over how many days back the roster's figures count (./TechniciansScreen.tsx).

import { Segmented } from "@maneman/ui/Segmented";
import { apiNow } from "@maneman/web-kit/clock";
import { addDays, todayInIndia } from "@maneman/web-kit/dates";
import { technicians } from "../content.ts";
import { useIsPhone } from "../lib/media.ts";
import styles from "./technicians-screen.module.css";

const DAY_MS = 86_400_000;

/** The periods offered beside the one shown: a month, a quarter and a year. */
const PERIODS = [30, 90, 365];

/**
 * A segment each, ops's own period until another is chosen, and none before the figures say which they count over; on a
 * phone, in one row of fewer words.
 */
export function PeriodChoice(props: {
  readonly counted: { readonly from: string; readonly to: string } | null;
  readonly onFrom?: (from: string) => void;
}) {
  const { counted } = props;
  const days =
    counted === null ? null : String(Math.round((Date.parse(counted.to) - Date.parse(counted.from)) / DAY_MS));
  const offered = [...new Set([...PERIODS, ...(days === null ? [] : [Number(days)])])].sort(
    (one, other) => one - other,
  );
  const words = useIsPhone() ? technicians.work.shortDays : technicians.work.days;
  return (
    <Segmented
      label={technicians.work.over}
      className={styles.period}
      options={offered.map((each) => [String(each), words(each)] as const)}
      value={days}
      onChange={(chosen) => {
        // The route counts to tomorrow, so the last N days start N - 1 days before today.
        props.onFrom?.(addDays(todayInIndia(apiNow()), 1 - Number(chosen)));
      }}
    />
  );
}
