// Whether the sources agree, on the Marketing page (./MarketingScreen.tsx): for Google's and Meta's ads, the ad
// platform's clicks, GA4's sessions, our own site visitors and those of them whose page was on screen, over the days
// chosen, and opened, day by day. A day where GA4's and ours are more than a tenth apart is marked.

import { Badge } from "@maneman/ui/Badge";
import { NoValue } from "@maneman/ui/NoValue";
import { Note } from "@maneman/ui/Note";
import { Panel } from "@maneman/ui/Panel";
import { FIGURE, RowHead, Table, TableScroll } from "@maneman/ui/Table";
import { classes } from "@maneman/ui/classes";
import { percent, quantity } from "@maneman/web-kit/figures";
import { plainDay } from "@maneman/web-kit/plain-date";
import { channelNamed } from "@rules/policy/channels.ts";
import { Fragment, useState, type ReactNode } from "react";
import { marketing as copy } from "../content/marketing.ts";
import type { Marketing } from "./marketing-api.ts";
import { Name } from "./Name.tsx";
import s from "./marketing.module.css";
import { STATE_TONES } from "../lib/state-tones.ts";

const words = copy.agree;
const APART = 0.1;
const CHANNELS = ["google_ads", "meta_ads"] as const;
interface Counts {
  readonly clicks: number;
  readonly sessions: number | null;
  readonly visitors: number;
  /** Left out by an API from before pages said so. */
  readonly seen?: number | null;
}
const gapOf = (c: Counts) => {
  const most = Math.max(c.sessions ?? 0, c.visitors);
  return c.sessions === null || most === 0 ? 0 : Math.abs(c.sessions - c.visitors) / most;
};
/** The days known, added up; null where none is. */
const known = (counts: readonly (number | null | undefined)[]): number | null => {
  const those = counts.filter((n) => typeof n === "number");
  return those.length === 0 ? null : those.reduce((sum, n) => sum + n, 0);
};
const add = (days: readonly Counts[]): Counts => ({
  clicks: days.reduce((n, d) => n + d.clicks, 0),
  sessions: known(days.map((d) => d.sessions)),
  visitors: days.reduce((n, d) => n + d.visitors, 0),
  // A part of the visitors beside it, so no total where a day of theirs is not known.
  seen: days.every((d) => typeof d.seen === "number") ? known(days.map((d) => d.seen)) : null,
});

/** Whether GA4 has been read at all: until then its column is a dash. */
const ga4Read = (read: Marketing): boolean => {
  const ga4 = read.reads.find((r) => r.source === "ga4");
  return ga4 !== undefined && ga4.set_up && ga4.read_at !== null;
};

function Cells({ c, none, state }: { c: Counts; none: boolean; state: ReactNode }) {
  return (
    <>
      <td className={FIGURE}>{quantity(c.clicks)}</td>
      <td className={FIGURE}>{none || c.sessions === null ? <NoValue /> : quantity(c.sessions)}</td>
      <td className={FIGURE}>{quantity(c.visitors)}</td>
      <td className={FIGURE}>{typeof c.seen === "number" ? quantity(c.seen) : <NoValue />}</td>
      <td className={classes(s.state, s.after)}>{none ? <NoValue /> : state}</td>
    </>
  );
}

function ChannelRows({ id, days, none }: { id: string; days: Marketing["sources"]; none: boolean }) {
  const [open, setOpen] = useState(false);
  const apart = days.filter((d) => gapOf(d) > APART).length;
  const dayState = (d: Counts) => {
    const by = percent(gapOf(d) * 100);
    return gapOf(d) > APART ? <Badge tone={STATE_TONES.figures.differ}>{words.apart(by)}</Badge> : words.apart(by);
  };
  return (
    <Fragment>
      <tr>
        <RowHead>
          <Name
            name={channelNamed(id)}
            level={0}
            opens={days.length > 0}
            open={open}
            onFlip={() => {
              setOpen(!open);
            }}
          />
        </RowHead>
        <Cells
          c={add(days)}
          none={none}
          state={
            apart === 0 ? (
              <Badge tone={STATE_TONES.figures.agree}>{words.agree}</Badge>
            ) : (
              <Badge tone={STATE_TONES.figures.differ}>{words.daysApart(apart)}</Badge>
            )
          }
        />
      </tr>
      {open &&
        [...days].reverse().map((d) => (
          <tr key={d.day}>
            <RowHead>
              <Name name={plainDay(d.day)} level={1} opens={false} open={false} onFlip={() => undefined} />
            </RowHead>
            <Cells c={d} none={none} state={dayState(d)} />
          </tr>
        ))}
    </Fragment>
  );
}

export function Agree({ read }: { read: Marketing }) {
  const none = !ga4Read(read);
  return (
    <Panel titleId="agree" title={words.title}>
      {none && <Note>{words.notRead}</Note>}
      <TableScroll labelledBy="agree">
        <Table className={s.agree}>
          <thead>
            <tr>
              <th scope="col">{words.channel}</th>
              {words.heads.map((h) => (
                <th key={h} scope="col" className={FIGURE}>
                  {h}
                </th>
              ))}
              <th scope="col" className={s.after}>
                {words.state}
              </th>
            </tr>
          </thead>
          <tbody>
            {CHANNELS.map((id) => (
              <ChannelRows key={id} id={id} days={read.sources.filter((d) => d.channel === id)} none={none} />
            ))}
          </tbody>
        </Table>
      </TableScroll>
    </Panel>
  );
}
