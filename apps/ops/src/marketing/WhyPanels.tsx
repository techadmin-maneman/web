// Google's and Meta's own say on why, as a pair, on the Marketing page (./MarketingScreen.tsx): each campaign or ad, a
// few figures, and what holds it back against the limits Settings sets (./figures.ts); where Meta's ads ran, beneath.

import { percent } from "@maneman/web-kit/figures";
import { Badge } from "@maneman/ui/Badge";
import { NoValue } from "@maneman/ui/NoValue";
import { Note } from "@maneman/ui/Note";
import { Panel } from "@maneman/ui/Panel";
import { Photo } from "@maneman/ui/Photo";
import { ShareBar } from "@maneman/ui/ShareBar";
import { FIGURE, RowHead, Table, TableScroll } from "@maneman/ui/Table";
import { classes } from "@maneman/ui/classes";
import { useEffect, useState } from "react";
import { marketing as copy } from "../content/marketing.ts";
import { arrivedOf, googleHeld, metaHeld, metaOf, nameOf, ratingOf, whole, type Held } from "./figures.ts";
import type { Marketing, MarketingRow } from "./marketing-api.ts";
import s from "./marketing.module.css";
import { STATE_TONES } from "../lib/state-tones.ts";

const Holds = ({ what }: { what: Held }) =>
  what === null ? (
    <Badge tone={STATE_TONES.figures.agree}>{copy.held.none}</Badge>
  ) : (
    <Badge tone={STATE_TONES.figures.differ}>{what}</Badge>
  );
const shareOf = (n: number | null) => (n === null ? <NoValue /> : percent(n));
const hundred = (n: number | null) => (n === null ? null : n * 100);
const channel = (channels: readonly MarketingRow[], id: string) => channels.find((c) => c.id === id);
const named = (row: MarketingRow) => nameOf(row, () => "");

const Heads = ({ first, heads, after }: { first: string; heads: readonly string[]; after: readonly string[] }) => (
  <thead>
    <tr>
      <th scope="col">{first}</th>
      {heads.map((h) => (
        <th key={h} scope="col" className={FIGURE}>
          {h}
        </th>
      ))}
      {after.map((h) => (
        <th key={h} scope="col" className={s.after}>
          {h}
        </th>
      ))}
    </tr>
  </thead>
);

/** Google's search campaigns: how much of the searches each was shown in, why not, and how many clicks arrived. */
export function GooglePanel({ read, channels }: { read: Marketing; channels: readonly MarketingRow[] }) {
  const campaigns = channel(channels, "google_ads")?.rows ?? [];
  const rows = read.search_shares.flatMap((share) => {
    const row = campaigns.find((c) => c.id === `campaign:${share.campaign_id}`);
    return row === undefined ? [] : [{ row, share }];
  });
  if (rows.length === 0) return null;
  return (
    <Panel titleId="google" title={copy.google.title}>
      <TableScroll labelledBy="google">
        <Table className={s.why}>
          <Heads first={copy.google.campaign} heads={copy.google.heads} after={[copy.heldBy]} />
          <tbody>
            {rows.map(({ row, share }) => (
              <tr key={row.id}>
                <RowHead>{named(row)}</RowHead>
                <td className={FIGURE}>{shareOf(hundred(share.shown))}</td>
                <td className={FIGURE}>{shareOf(hundred(share.budget_lost))}</td>
                <td className={FIGURE}>{shareOf(hundred(share.rank_lost))}</td>
                <td className={FIGURE}>{shareOf(arrivedOf(row))}</td>
                <td className={s.after}>
                  <Holds what={googleHeld(share, row, read.limits)} />
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      </TableScroll>
    </Panel>
  );
}

/** The kinds of picture the read keeps: an SVG can carry a script. */
const PICTURE = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/;

/**
 * Meta's picture as the read keeps it, a data: address, shown by a blob: one: the console's policy lets images come
 * from blob: and not data:, so nothing else may slip in by one.
 */
function usePicture(data: string | null): string | null {
  const [blob, setBlob] = useState<string | null>(null);
  useEffect(() => {
    const [, type, base64] = PICTURE.exec(data ?? "") ?? [];
    if (type === undefined || base64 === undefined) {
      setBlob(null);
      return;
    }
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const made = URL.createObjectURL(new Blob([bytes], { type }));
    setBlob(made);
    return () => {
      URL.revokeObjectURL(made);
    };
  }, [data]);
  return blob;
}

/** An ad's picture beside its name, which says what it is. */
const Pic = ({ data }: { data: string | null }) => (
  <span className={s.pic}>
    <Photo src={usePicture(data)} failed={!PICTURE.test(data ?? "")} alt="" shape="1/1" corner="small" small />
  </span>
);

function Places({ read }: { read: Marketing }) {
  const all = read.meta_places.reduce((n, p) => n + p.spend, 0);
  // With no places kept from an earlier read, there is no table for "as last read" to point at.
  if (all === 0) return read.meta_places_failing ? <Note>{copy.meta.placesUnread}</Note> : null;
  const stale = read.meta_places_failing ? <Note>{copy.meta.placesStale}</Note> : null;
  return (
    <>
      {stale}
      <TableScroll labelledBy="meta">
        <Table className={classes(s.why, s.places)}>
          <thead>
            <tr>
              <th scope="col">{copy.meta.place}</th>
              <th scope="col">{copy.meta.placeShare}</th>
              {copy.meta.placeHeads.map((h) => (
                <th key={h} scope="col" className={FIGURE}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {read.meta_places.map((p) => (
              <tr key={p.place}>
                <RowHead>{copy.meta.places[p.place]}</RowHead>
                <td>
                  <ShareBar
                    className={s.bar}
                    parts={[{ key: p.place, value: p.spend, tone: "soft" }]}
                    of={all}
                    height={12}
                  />
                </td>
                <td className={FIGURE}>{whole(p.spend)}</td>
                <td className={FIGURE}>
                  {p.impressions === 0 ? <NoValue /> : percent((p.clicks / p.impressions) * 100)}
                </td>
                <td className={FIGURE}>{p.clicks === 0 ? <NoValue /> : whole(p.spend / p.clicks)}</td>
              </tr>
            ))}
          </tbody>
        </Table>
      </TableScroll>
    </>
  );
}

/** Meta's ads: how often each person saw one, how many watched on, how many arrived, and Meta's lowest rating. */
export function MetaPanel({ read, channels }: { read: Marketing; channels: readonly MarketingRow[] }) {
  const ads = (channel(channels, "meta_ads")?.rows ?? []).flatMap((c) => c.rows.filter((r) => r.kind === "ad"));
  const rows = ads.flatMap((row) => {
    const ad = read.meta_ads.find((a) => `ad:${a.ad_id}` === row.id);
    return ad === undefined ? [] : [{ row, ad }];
  });
  if (rows.length === 0) return null;
  return (
    <Panel titleId="meta" title={copy.meta.title}>
      <TableScroll labelledBy="meta">
        <Table className={s.why}>
          <Heads first={copy.meta.ad} heads={copy.meta.heads} after={[copy.meta.rating, copy.heldBy]} />
          <tbody>
            {rows.map(({ row, ad }) => {
              const { opening, end, arrived } = metaOf(ad);
              return (
                <tr key={row.id}>
                  <RowHead>
                    <span className={s.withPic}>
                      <Pic data={ad.picture} />
                      {named(row)}
                    </span>
                  </RowHead>
                  <td className={FIGURE}>{ad.frequency === null ? <NoValue /> : ad.frequency.toFixed(1)}</td>
                  <td className={FIGURE}>{shareOf(opening)}</td>
                  <td className={FIGURE}>{shareOf(end)}</td>
                  <td className={FIGURE}>{shareOf(arrived)}</td>
                  <td className={s.after}>{ratingOf(ad) ?? <NoValue />}</td>
                  <td className={s.after}>
                    <Holds what={metaHeld(ad, read.limits)} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      </TableScroll>
      <Places read={read} />
    </Panel>
  );
}
