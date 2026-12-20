import { addDays, fullDate, shortDate } from "@maneman/web-kit/dates";
import { keptWhole } from "@maneman/web-kit/kept-whole";

/** How far off a day is, either way, before it needs its year to be told from the next one's. */
const SAME_YEAR_DAYS = 300;

/** "Sat 12 Dec", or "12 Dec 2025" where that could be another year's. */
export const dayNear = (day: string, today: string): string =>
  keptWhole(
    day > addDays(today, -SAME_YEAR_DAYS) && day < addDays(today, SAME_YEAR_DAYS) ? shortDate(day) : fullDate(day),
  );
