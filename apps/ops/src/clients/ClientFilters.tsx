// How the list of clients is narrowed beneath its views: by city, how they found us, package, whether they wear another
// brand's hair patch, Care person, when their last visit was, the day they joined and a campaign link they came through, every one of them together.

import { CHANNELS } from "@rules/policy/channels.ts";
import type { ClientList as Listed, ClientListQuery } from "../api.ts";
import { clientFilters as copy } from "../content/client-city.ts";
import { ownPatchList } from "../content/own-patch-list.ts";
import { useCity } from "../lib/city.ts";
import { JoinedPeriod } from "../lib/ListNarrowing.tsx";
import { narrowedBy, Pick } from "../lib/Pick.tsx";
import { staffName } from "../lib/who.ts";
import { LAST_VISITS } from "./clients-asked.ts";

/**
 * The campaign links to narrow to: those offered, and one from the address the list has not offered, or not yet, by the
 * filter's own name rather than its ID.
 */
function linkChoices(link: string | undefined, offered: Listed | null): (readonly [string, string])[] {
  const links = (offered?.links ?? []).map(({ id, name }) => [id, name] as const);
  return link === undefined || links.some(([id]) => id === link) ? links : [[link, copy.link], ...links];
}

function OwnPatchPick(props: {
  readonly query: ClientListQuery;
  readonly narrow: (asked: Pick<ClientListQuery, "hair_patch">) => void;
}) {
  return (
    <Pick
      label={ownPatchList.patch}
      all={ownPatchList.any}
      value={props.query.hair_patch}
      choices={[["own", ownPatchList.own]]}
      onPick={(value) => {
        props.narrow({ hair_patch: value === "own" ? value : undefined });
      }}
    />
  );
}

export function ClientFilters(props: {
  readonly query: ClientListQuery;
  /** What may be chosen, as the list last read it. */
  readonly offered: Listed | null;
  readonly onQuery: (query: ClientListQuery) => void;
}) {
  const { query, offered } = props;
  const { city: chosenAbove } = useCity();
  const narrow = (asked: Parameters<typeof narrowedBy<ClientListQuery>>[1]) => {
    props.onQuery(narrowedBy(query, asked));
  };
  return (
    <>
      {/* The header's city narrows every page already. */}
      {chosenAbove === null && (
        <Pick
          label={copy.city}
          all={copy.allCities}
          value={query.city}
          choices={(offered?.cities ?? []).map((name) => [name, name])}
          onPick={(city) => {
            narrow({ city });
          }}
        />
      )}
      <Pick
        label={copy.source}
        all={copy.allSources}
        value={query.source}
        choices={CHANNELS.map(({ code, channel }) => [code, channel])}
        onPick={(value) => {
          narrow({ source: CHANNELS.find(({ code }) => code === value)?.code });
        }}
      />
      <Pick
        label={copy.package}
        all={copy.allPackages}
        value={query.package}
        choices={(offered?.packages ?? []).map(({ code, name }) => [code, name])}
        onPick={(value) => {
          narrow({ package: value });
        }}
      />
      <OwnPatchPick query={query} narrow={narrow} />
      <Pick
        label={copy.carePerson}
        all={copy.anyone}
        value={query.care_person}
        choices={(offered?.care_people ?? []).map((email) => [email, staffName(email)])}
        onPick={(value) => {
          narrow({ care_person: value });
        }}
      />
      <Pick
        label={copy.lastVisit}
        all={copy.anyLastVisit}
        value={query.last_visit}
        choices={LAST_VISITS.map((each) => [each, copy.lastVisits[each]])}
        onPick={(value) => {
          narrow({ last_visit: LAST_VISITS.find((each) => each === value) });
        }}
      />
      <Pick
        label={copy.link}
        all={copy.anyLink}
        value={query.link}
        choices={linkChoices(query.link, offered)}
        onPick={(value) => {
          narrow({ link: value });
        }}
      />
      <JoinedPeriod
        period={{ from: query.joined_from ?? "", to: query.joined_to ?? "" }}
        onPeriod={({ from, to }) => {
          narrow({ joined_from: from === "" ? undefined : from, joined_to: to === "" ? undefined : to });
        }}
      />
    </>
  );
}
