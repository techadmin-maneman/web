// Growth · Cohorts: the days people joined in, over both of its tables: those who reached us, by how far they got
// (./LeadGroups.tsx), and beneath them, while any are marked for the console, the cohorts Growth built in PostHog
// (./PosthogCohorts.tsx).

import type { DayRange } from "@maneman/ui/calendar-days";
import { DateRange } from "@maneman/ui/DateRange";
import form from "@maneman/ui/forms.module.css";
import { namedWords } from "@maneman/ui/period-words";
import { Toolbar } from "@maneman/ui/Toolbar";
import { useLoad } from "@maneman/ui/useLoad";
import { apiNow } from "@maneman/web-kit/clock";
import { addDays, todayInIndia } from "@maneman/web-kit/dates";
import { useCallback, useState } from "react";
import { cohorts as copy } from "../content/cohorts.ts";
import { leadGroupsApi } from "./cohorts-api.ts";
import { LeadGroups } from "./LeadGroups.tsx";
import { PosthogCohorts } from "./PosthogCohorts.tsx";

/** The days the page opens on. */
const lastThirty = (today: string): DayRange => ({ from: addDays(today, -29), to: today });

export function CohortsScreen() {
  const today = todayInIndia(apiNow());
  const [range, setRange] = useState(() => lastThirty(today));
  const read = useCallback(() => leadGroupsApi.list(range), [range]);
  const [leads, retry] = useLoad(read, `lead-groups ${range.from} ${range.to}`);
  const joined = { range, joined: namedWords(copy.joined, range, { max: today }) ?? copy.anyDay };
  return (
    <div className={form.screen}>
      <Toolbar label={copy.joined}>
        <DateRange named label={copy.joined} any={copy.anyDay} range={range} max={today} onRange={setRange} />
      </Toolbar>
      <LeadGroups {...joined} loaded={leads} onRetry={retry} />
      <PosthogCohorts {...joined} held={leads.state === "loading"} />
    </div>
  );
}
