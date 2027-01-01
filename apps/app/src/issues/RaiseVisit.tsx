// The visit an issue is about, if one (./RaiseScreen.tsx): the client's last four, a visit a link named among them, and
// none. Nothing to choose before a first visit.

import { ChoiceGroup, Radio } from "@maneman/ui/Field";
import { useLoad } from "@maneman/ui/useLoad";
import { fullDate } from "@maneman/web-kit/dates";
import { api, type Visits, type VisitSummary } from "../api.ts";
import { issues } from "../content.ts";
import { technicianOf, visitTitle } from "../lib/visit.ts";
import styles from "./raise.module.css";

const RECENT = 4;

/** The last few past, newest first, and the one the link names: one just closed still stands among those to come. */
const toShow = ({ past, upcoming }: Visits, linked: string | null): VisitSummary[] => [
  ...upcoming.filter((visit) => visit.id === linked),
  ...past.filter((visit, index) => index < RECENT || visit.id === linked),
];

export function RaiseVisit({
  linked,
  chosen,
  onChoose,
}: {
  /** The visit the link names, kept whatever this list says of it: only the API knows whose it is. */
  linked: string | null;
  chosen: string | null;
  onChoose: (visit: string | null) => void;
}) {
  const [loaded] = useLoad(api.visits);
  const copy = issues.raise;
  if (loaded.state !== "loaded") return null;
  const recent = toShow(loaded.value, linked);
  if (recent.length === 0) return null;
  return (
    <ChoiceGroup
      className={styles.visits}
      ruled
      legend={
        <>
          {copy.visit} <span className={styles.hint}>{copy.visitHint}</span>
        </>
      }
    >
      {recent.map((visit) => (
        <Radio
          key={visit.id}
          name="visit"
          checked={chosen === visit.id}
          onChange={() => {
            onChoose(visit.id);
          }}
          label={fullDate(visit.date)}
          detail={[visitTitle(visit), ...technicianOf(visit)].join(" · ")}
        />
      ))}
      <Radio
        name="visit"
        checked={chosen === null}
        onChange={() => {
          onChoose(null);
        }}
        label={copy.noVisit}
      />
    </ChoiceGroup>
  );
}
