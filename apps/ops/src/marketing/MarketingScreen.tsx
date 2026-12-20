// Growth · Marketing (docs/decisions/0425-the-marketing-page.md): for the days chosen against as many before, what the
// ads cost and brought, what each channel, campaign and ad brought, spend by day, Google's and Meta's say on what holds
// each back, and whether the ad platforms, GA4 and our own visits agree.

import type { DayRange } from "@maneman/ui/calendar-days";
import { DateRange } from "@maneman/ui/DateRange";
import { EmptyState } from "@maneman/ui/EmptyState";
import form from "@maneman/ui/forms.module.css";
import { Note } from "@maneman/ui/Note";
import { Panel } from "@maneman/ui/Panel";
import { StatTile, StatTiles } from "@maneman/ui/StatTile";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { Toolbar } from "@maneman/ui/Toolbar";
import { useLoad } from "@maneman/ui/useLoad";
import { apiNow } from "@maneman/web-kit/clock";
import { addDays, indiaClock, indiaDate, todayInIndia } from "@maneman/web-kit/dates";
import { plainDay, plainRange } from "@maneman/web-kit/plain-date";
import { useCallback, useState } from "react";
import { marketing as copy } from "../content/marketing.ts";
import { useHeaderSub } from "../frame/PageHead.tsx";
import { Agree } from "./Agree.tsx";
import { Brought, type OnPeople } from "./Brought.tsx";
import { ByDay } from "./ByDay.tsx";
import { totals, whole, type Total } from "./figures.ts";
import type { Marketing } from "./marketing-api.ts";
import { marketingApi, treeOf } from "./marketing-api.ts";
import { MarketingPeople, type Asked } from "./MarketingPeople.tsx";
import { GooglePanel, MetaPanel } from "./WhyPanels.tsx";

const GAP = "\u00a0";
const rangeWords = (from: string, to: string) => plainRange(from, to).join(" to ");

/** The ads' figures at the head, each against the days before. */
function Tiles({ ads, money, prior }: { ads: Total; money: boolean; prior: boolean }) {
  const { now, before } = ads;
  const note = (n: string) => (prior ? copy.tiles.before(n) : undefined);
  return (
    <StatTiles>
      <StatTile label={copy.tiles.spend} value={whole(now.spend)} note={note(whole(before.spend))} />
      <StatTile label={copy.tiles.leads} value={now.leads} note={note(String(before.leads))} />
      <StatTile label={copy.tiles.booked} value={now.booked} note={note(String(before.booked))} />
      <StatTile label={copy.tiles.fits} value={now.fits} note={note(String(before.fits))} />
      {money && (
        <StatTile label={copy.tiles.revenue} value={whole(now.revenue ?? 0)} note={note(whole(before.revenue ?? 0))} />
      )}
    </StatTiles>
  );
}

/** A source whose last read failed, and when it last came in. */
function Stale({ read }: { read: Marketing }) {
  const failing = read.reads.filter((r) => r.failing && r.read_at !== null);
  return failing.map((r) => {
    const at = r.read_at ?? "";
    return (
      <Note key={r.source}>
        {copy.stale(copy.sources[r.source], `${plainDay(indiaDate(at))} at ${indiaClock(at)}`)}
      </Note>
    );
  });
}

function Whole({ read, range }: { read: Marketing; range: DayRange }) {
  const [asked, setAsked] = useState<Asked | null>(null);
  const channels = treeOf(read.channels);
  const sums = totals(channels, read.money);
  const then = read.before === null ? null : rangeWords(read.before.from, read.before.to);
  const onPeople: OnPeople = (path, step, name, n) => {
    setAsked({ path, step, name, n });
  };
  if (nothingIn(read))
    return (
      <Panel titleId="none" title={copy.brought.title}>
        <EmptyState look="panel" line={copy.empty} />
      </Panel>
    );
  const joined = copy.people.joinedIn(rangeWords(read.days.from ?? read.days.to, read.days.to));
  return (
    <>
      <Tiles ads={sums.ads} money={read.money} prior={then !== null} />
      <Brought
        rows={{ channels, money: read.money, totals: sums }}
        then={then}
        note={<Stale read={read} />}
        onPeople={onPeople}
      />
      <ByDay read={read} />
      <GooglePanel read={read} channels={channels} />
      <MetaPanel read={read} channels={channels} />
      <Agree read={read} />
      {asked !== null && (
        <MarketingPeople
          asked={asked}
          range={range}
          joined={joined}
          onClose={() => {
            setAsked(null);
          }}
        />
      )}
    </>
  );
}

/** Whether the days hold no spend and no leads: the page says so and sets them against nothing. */
function nothingIn(read: Marketing): boolean {
  const all = totals(treeOf(read.channels), read.money).all.now;
  return all.spend === 0 && all.leads === 0;
}

/** The days the page opens on: the seven to yesterday. */
const lastSeven = (today: string): DayRange => ({ from: addDays(today, -7), to: addDays(today, -1) });

export function MarketingScreen() {
  const today = todayInIndia(apiNow());
  const [range, setRange] = useState(() => lastSeven(today));
  const read = useCallback(() => marketingApi.read(range), [range]);
  const [loaded, retry] = useLoad(read, `marketing ${range.from} ${range.to}`);
  const before = loaded.state === "loaded" && !nothingIn(loaded.value) ? loaded.value.before : null;
  const span = before === null ? 0 : plainSpan(before.from, before.to);
  useHeaderSub(before === null || span === 0 ? GAP : copy.against(span, rangeWords(before.from, before.to)));
  return (
    <div className={form.screen}>
      <Toolbar label={copy.days}>
        <DateRange label={copy.days} any={copy.anyDay} range={range} max={addDays(today, -1)} onRange={setRange} />
      </Toolbar>
      {loaded.state === "loading" && <PanelLoading />}
      {loaded.state === "failed" && <PanelFailed onRetry={retry} requestId={loaded.requestId} />}
      {loaded.state === "loaded" && <Whole read={loaded.value} range={range} />}
    </div>
  );
}

/** How many days from one to the other, both counted. */
function plainSpan(from: string, to: string): number {
  let n = 1;
  for (let day = from; day < to; day = addDays(day, 1)) n += 1;
  return n;
}
