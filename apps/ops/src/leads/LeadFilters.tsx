// How the Leads page is narrowed: where they stand, a chip each with how many; and beneath, by city, source, owner, the
// patch they wear, their follow-up and the day they joined. On a phone these stand in a drawer beside the search.

import { ToggleButton } from "@maneman/ui/ToggleButton";
import { ToggleGroup } from "@maneman/ui/ToggleGroup";
import { CHANNELS } from "@rules/policy/channels.ts";
import { LEAD_STEPS } from "@rules/policy/leads.ts";
import { useEffect, useRef } from "react";
import { leads as copy } from "../content/leads.ts";
import { useCity } from "../lib/city.ts";
import { JoinedPeriod } from "../lib/ListNarrowing.tsx";
import { narrowedBy, Pick } from "../lib/Pick.tsx";
import { staffName } from "../lib/who.ts";
import { FOLLOW_UPS, PATCHES, type LeadQuery } from "./leads-asked.ts";
import type { LeadsFound } from "./leads-api.ts";
import styles from "./leads.module.css";

interface NarrowProps {
  readonly query: LeadQuery;
  /** As the list last read had them; null until it is read. */
  readonly found: LeadsFound | null;
  /** Narrowed afresh, from the first page. */
  readonly onQuery: (query: LeadQuery) => void;
}

const firstPage = ({ cursor: _, ...query }: LeadQuery): LeadQuery => query;

export function LeadSteps({ query, found, onQuery }: NarrowProps) {
  const steps = useRef<HTMLDivElement>(null);
  const counted = found !== null;
  // A phone's steps run past its edge: the one chosen is brought to the middle, the page itself staying where it is.
  useEffect(() => {
    const row = steps.current;
    const chosen = row?.querySelector("[aria-checked=true]")?.getBoundingClientRect();
    if (row === null || chosen === undefined) return;
    const room = row.getBoundingClientRect();
    row.scrollLeft += chosen.left + chosen.width / 2 - (room.left + room.width / 2);
  }, [query.step, counted]);
  return (
    <ToggleGroup ref={steps} className={styles.steps} label={copy.view}>
      {(["open", ...LEAD_STEPS] as const).map((each) => (
        <ToggleButton
          key={each}
          pressed={(query.step ?? "open") === each}
          count={found?.counts[each]}
          onClick={() => {
            const { step: _, follow_up: followUp, ...rest } = firstPage(query);
            // One lost has no follow-up to narrow by.
            const kept = followUp === undefined || each === "lost" ? rest : { ...rest, follow_up: followUp };
            onQuery(each === "open" ? kept : { ...kept, step: each });
          }}
        >
          {copy.steps[each]}
        </ToggleButton>
      ))}
    </ToggleGroup>
  );
}

/** What Nobody yet stands for among the owners: the API takes it as an empty one, which here chooses anyone. */
const NOBODY = "nobody";

export function LeadFilters({ query, found, onQuery }: NarrowProps) {
  const words = copy.filters;
  const { city: chosenAbove } = useCity();
  const narrow = (asked: Parameters<typeof narrowedBy<LeadQuery>>[1]) => {
    onQuery(narrowedBy(query, asked));
  };
  return (
    <>
      {/* The header's city narrows every page already. */}
      {chosenAbove === null && (
        <Pick
          label={words.city}
          all={words.allCities}
          value={query.city}
          choices={(found?.choices.cities ?? (query.city === undefined ? [] : [query.city])).map((name) => [
            name,
            name,
          ])}
          onPick={(city) => {
            narrow({ city });
          }}
        />
      )}
      <Pick
        label={words.source}
        all={words.allSources}
        value={query.source}
        choices={CHANNELS.map(({ code, channel }) => [code, channel])}
        onPick={(value) => {
          narrow({ source: CHANNELS.find(({ code }) => code === value)?.code });
        }}
      />
      <Pick
        label={words.owner}
        all={words.anyOwner}
        value={query.owner === "" ? NOBODY : query.owner}
        choices={[
          ...(found?.owners ?? []).map((email) => [email, staffName(email)] as const),
          [NOBODY, words.nobody] as const,
        ]}
        onPick={(value) => {
          narrow({ owner: value === NOBODY ? "" : value });
        }}
      />
      <Pick
        label={words.patch}
        all={words.anyPatch}
        value={query.patch}
        choices={PATCHES.map((each) => [each, words.patches[each]])}
        onPick={(value) => {
          narrow({ patch: PATCHES.find((each) => each === value) });
        }}
      />
      {query.step !== "lost" && (
        <Pick
          label={words.followUp}
          all={words.anyFollowUp}
          value={query.follow_up}
          choices={FOLLOW_UPS.map((each) => [each, words.followUps[each]])}
          onPick={(value) => {
            narrow({ follow_up: FOLLOW_UPS.find((each) => each === value) });
          }}
        />
      )}
      <JoinedPeriod
        period={{ from: query.joined_from ?? "", to: query.joined_to ?? "" }}
        onPeriod={({ from, to }) => {
          narrow({ joined_from: from === "" ? undefined : from, joined_to: to === "" ? undefined : to });
        }}
      />
    </>
  );
}
