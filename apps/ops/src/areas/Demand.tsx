// Demand under Areas (docs/decisions/0224-demand-and-the-next-to-open.md): the pincodes to open next, by
// those waiting and those who looked them up on the site, and how the last thirty days' launches went.

import { AreaSection } from "./AreaSection.tsx";

import { Panel } from "@maneman/ui/Panel";
import { EmptyState } from "@maneman/ui/EmptyState";
import { useLoad } from "@maneman/ui/useLoad";
import { plainDay } from "@maneman/web-kit/plain-date";
import { areas } from "../content/areas.ts";
import { typeLook } from "@maneman/ui/type";
import shared from "./areas.module.css";
import { areasApi } from "./areas-api.ts";

const copy = areas.demand;

/** The pincodes not served, most waiting first, then most looked up. */
export function NextToOpen() {
  const [loaded] = useLoad(areasApi.nextToOpen);
  if (loaded.state !== "loaded") return null;
  const { pincodes } = loaded.value;
  return (
    <Panel titleId="next-to-open" title={copy.nextTitle}>
      {pincodes.length === 0 ? (
        <EmptyState look="panel" line={copy.nextNone} />
      ) : (
        <ul className={shared.panelList}>
          {pincodes.map((each) => (
            <li key={each.pincode} className={shared.launchItem}>
              <p className={shared.launchLine}>
                {each.pincode} {copy.place(each.city, each.area, each.district, each.state)}
              </p>
              <p className={typeLook("body", shared.note)}>{copy.figures(each.waiting, each.looked)}</p>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

/** The pincodes launched in the last thirty days, newest first, with who was told and what has been booked. */
export function RecentLaunches() {
  const [loaded] = useLoad(areasApi.recentLaunches);
  if (loaded.state !== "loaded") return null;
  const { launches } = loaded.value;
  return (
    <AreaSection id="area-recent" title={copy.recentTitle}>
      {launches.length === 0 && <p className={typeLook("body", shared.note)}>{copy.recentNone}</p>}
      <ul className={shared.launchList}>
        {launches.map((each) => (
          <li key={each.pincode} className={shared.launchItem}>
            <p className={shared.launchLine}>
              {copy.recent(each.pincode, each.area, each.city, plainDay(each.launched_on))}
            </p>
            <p className={typeLook("body", shared.note)}>{copy.recentFigures(each.told, each.booked)}</p>
          </li>
        ))}
      </ul>
    </AreaSection>
  );
}
