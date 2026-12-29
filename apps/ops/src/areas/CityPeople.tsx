// Who waits for a city and gave no pincode, beside the Waitlist (docs/decisions/0424-a-city-with-no-pincode.md): each by
// name, with whether we may message them when we launch there, going to their page.

import { Badge } from "@maneman/ui/Badge";
import { Drawer } from "@maneman/ui/Drawer";
import { EmptyState } from "@maneman/ui/EmptyState";
import { ListRow, ListRows } from "@maneman/ui/ListRow";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { useLoad } from "@maneman/ui/useLoad";
import { apiNow } from "@maneman/web-kit/clock";
import { indiaDate, listDate, yearInIndia } from "@maneman/web-kit/dates";
import { useCallback, useId } from "react";
import { waitlist } from "../content/areas.ts";
import { calledOf } from "../lib/called.ts";
import { personPath } from "../route.ts";
import { areasApi } from "./areas-api.ts";
import { STATE_TONES } from "../lib/state-tones.ts";

const copy = waitlist.people;

export function CityPeople(props: {
  readonly city: string;
  /** The city as its row says it, with its state where it is none of ours. */
  readonly place: string;
  readonly onClose: () => void;
}) {
  const { city, place } = props;
  const titleId = useId();
  const [loaded, retry] = useLoad(useCallback(() => areasApi.waitingIn(city), [city]));
  const thisYear = yearInIndia(apiNow());
  return (
    <Drawer titleId={titleId} title={place} sub={copy.sub} onClose={props.onClose}>
      {loaded.state === "loading" && <PanelLoading />}
      {loaded.state === "failed" && <PanelFailed onRetry={retry} requestId={loaded.requestId} />}
      {loaded.state === "loaded" && loaded.value.people.length === 0 && (
        <EmptyState look="panel" line={waitlist.empty} />
      )}
      {loaded.state === "loaded" && loaded.value.people.length > 0 && (
        <ListRows label={place}>
          {loaded.value.people.map((person) => (
            <ListRow
              key={person.id}
              title={calledOf(person.name, person.mobile)}
              meta={copy.added(person.is_lead, listDate(indiaDate(person.added_at), thisYear))}
              end={person.hears ? copy.optedIn : <Badge tone={STATE_TONES.client.no_consent}>{copy.noConsent}</Badge>}
              to={personPath(person.id)}
            />
          ))}
        </ListRows>
      )}
    </Drawer>
  );
}
