// Google's and Meta's spend on each of the days chosen, on the Marketing page (./MarketingScreen.tsx): a column a day,
// the days before marked on them, and every day's figures in a table beneath.

import { ColumnChart, type Column } from "@maneman/ui/ColumnChart";
import { Disclosure } from "@maneman/ui/Disclosure";
import { Legend } from "@maneman/ui/Legend";
import { Panel } from "@maneman/ui/Panel";
import { FIGURE, RowHead, Table, TableScroll } from "@maneman/ui/Table";
import { addDays } from "@maneman/web-kit/dates";
import { plainDay } from "@maneman/web-kit/plain-date";
import { marketing as copy } from "../content/marketing.ts";
import { whole } from "./figures.ts";
import type { Marketing } from "./marketing-api.ts";
import s from "./marketing.module.css";

type SpendDay = Marketing["spend_days"][number];
const words = copy.byDay;
const spendOf = (d: SpendDay) => d.google_ads + d.meta_ads;

/** Every day from the first to the last, a day the read has nothing for at nought. */
function everyDay(read: Marketing): SpendDay[] {
  const from = read.days.from ?? read.spend_days[0]?.day ?? read.days.to;
  const kept = new Map(read.spend_days.map((d) => [d.day, d]));
  const days: SpendDay[] = [];
  for (let day = from; day <= read.days.to; day = addDays(day, 1))
    days.push(kept.get(day) ?? { day, google_ads: 0, meta_ads: 0, leads: 0, booked: 0 });
  return days;
}

/** Meta's at the foot, Google's on it. */
const columnOf = (d: SpendDay, was: number | null): Column => ({
  key: d.day,
  day: d.day,
  was,
  parts: [
    { key: "meta", tone: "soft", value: d.meta_ads },
    { key: "google", tone: "strong", value: d.google_ads },
  ],
});

export function ByDay({ read }: { read: Marketing }) {
  const days = everyDay(read);
  const before = read.before === null ? null : read.spend_days_before;
  const wasOf = (i: number): number | null => {
    if (before === null || read.before === null) return null;
    const day = addDays(read.before.from, i);
    const was = before.find((d) => d.day === day);
    return was === undefined ? 0 : spendOf(was);
  };
  return (
    <Panel titleId="by-day" title={words.title}>
      <div className={s.keys}>
        <Legend
          label={words.title}
          items={[
            { key: "google", tone: "strong", name: words.google },
            { key: "meta", tone: "soft", name: words.meta },
            ...(before === null ? [] : [{ key: "before", tone: "before", name: words.before(days.length) } as const]),
          ]}
        />
      </div>
      <ColumnChart
        columns={days.map((d, i) => columnOf(d, wasOf(i)))}
        written={(total, isNarrow) => (isNarrow ? words.thousands(total) : whole(total))}
      />
      <Disclosure className={s.more} summary={words.every}>
        <TableScroll labelledBy="by-day">
          <Table>
            <thead>
              <tr>
                <th scope="col">{words.day}</th>
                {[words.google, words.meta, words.leads, words.booked].map((h) => (
                  <th key={h} scope="col" className={FIGURE}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[...days].reverse().map((d) => (
                <tr key={d.day}>
                  <RowHead>{plainDay(d.day)}</RowHead>
                  <td className={FIGURE}>{whole(d.google_ads)}</td>
                  <td className={FIGURE}>{whole(d.meta_ads)}</td>
                  <td className={FIGURE}>{d.leads}</td>
                  <td className={FIGURE}>{d.booked}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        </TableScroll>
      </Disclosure>
    </Panel>
  );
}
