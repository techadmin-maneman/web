// Operations · Usage (docs/decisions/0186-usage-and-shrinkage.md): how far use ran over expected, what was lost and who
// is flagged; then, over the last weeks, each technician's consumables against what their visits were expected to use,
// a row that opens to its items; and each place's losses, the flagged first.

import { EmptyState } from "@maneman/ui/EmptyState";
import { Panel } from "@maneman/ui/Panel";
import { StatTile, StatTiles } from "@maneman/ui/StatTile";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import form from "@maneman/ui/forms.module.css";
import { useLoad } from "@maneman/ui/useLoad";
import { useRef } from "react";
import { sumOf } from "@maneman/web-kit/figures";
import { roundRupees } from "@maneman/web-kit/money";
import { usage as copy } from "../content/usage.ts";
import { useHeaderSub } from "../frame/PageHead.tsx";
import { usageApi } from "./usage-api.ts";
import { Places } from "./Places.tsx";
import { Technicians } from "./Technicians.tsx";
import { expectedBy, lostBy, lostShare, overBy, overShare, type Usage } from "./usage-shares.tsx";
import { STATE_TONES } from "../lib/state-tones.ts";

const loadUsage = () => usageApi.usage();

/** The page's answers at a glance. */
function Figures(props: { usage: Usage; onPeople: () => void; onPlaces: () => void }) {
  const { technicians, places } = props.usage;
  const over = sumOf(technicians, overBy);
  const share = overShare(technicians);
  const shrinkage = lostShare(places);
  const people = technicians.filter((row) => row.flagged).length;
  const kits = places.filter((row) => row.flagged).length;
  const words = copy.figures;
  // A list of nobody is not opened.
  const opens = people + kits === 0 ? {} : { onOpen: people === 0 ? props.onPlaces : props.onPeople };
  return (
    <StatTiles>
      <StatTile
        label={words.over}
        value={copy.overValue(over)}
        tone={over > 0 ? STATE_TONES.sum.watch : "plain"}
        note={share === null ? "" : words.overOn(share, roundRupees(expectedBy(technicians)))}
      />
      <StatTile
        label={copy.places}
        value={roundRupees(lostBy(places))}
        note={shrinkage === null ? "" : words.shrinkage(shrinkage)}
      />
      <StatTile
        label={copy.flagged}
        value={people + kits}
        tone={people + kits > 0 ? STATE_TONES.limit.over : "plain"}
        note={words.flagged(people, kits)}
        {...opens}
      />
    </StatTiles>
  );
}

function UsageLoaded({ usage }: { usage: Usage }) {
  const { technicians, places } = usage;
  const people = useRef<HTMLHeadingElement>(null);
  const kits = useRef<HTMLHeadingElement>(null);
  return (
    <div className={form.screen}>
      <Figures usage={usage} onPeople={() => people.current?.focus()} onPlaces={() => kits.current?.focus()} />
      <Panel titleId="usage-technicians" title={copy.technicians} headingRef={people}>
        {technicians.length === 0 ? (
          <EmptyState look="panel" line={copy.noTechnicians} />
        ) : (
          <Technicians technicians={technicians} />
        )}
      </Panel>
      <Panel titleId="usage-places" title={copy.places} headingRef={kits}>
        {places.length === 0 ? <EmptyState look="panel" line={copy.noPlaces} /> : <Places places={places} />}
      </Panel>
    </div>
  );
}

export function UsageScreen() {
  const [loaded, retry] = useLoad(loadUsage);
  useHeaderSub(loaded.state === "loaded" ? copy.since(loaded.value.since) : undefined);
  return (
    <>
      {loaded.state === "loading" && <PanelLoading />}
      {loaded.state === "failed" && <PanelFailed onRetry={retry} requestId={loaded.requestId} />}
      {loaded.state === "loaded" && <UsageLoaded usage={loaded.value} />}
    </>
  );
}
