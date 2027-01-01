// The visit an issue is about, if one (./RaiseScreen.tsx): the client's last four, a visit a link named among them, and
// none. Nothing to choose before a first visit.

import { Button } from "@maneman/ui/Button";
import { Card } from "@maneman/ui/Card";
import { ChoiceGroup, Radio } from "@maneman/ui/Field";
import { InlineMessage } from "@maneman/ui/InlineMessage";
import { strong, typeLook } from "@maneman/ui/type";
import { classes } from "@maneman/ui/classes";
import { useLoad } from "@maneman/ui/useLoad";
import { states } from "@maneman/ui/words";
import { fullDate } from "@maneman/web-kit/dates";
import { api, type Visits, type VisitSummary } from "../api.ts";
import { errors, issues } from "../content.ts";
import { HoldsPlace } from "../home/index.ts";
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
  const [loaded, retry] = useLoad(api.visits);
  const copy = issues.raise;
  const legend = (
    <>
      {copy.visit} <span className={styles.hint}>{copy.visitHint}</span>
    </>
  );
  const title = <h2 className={typeLook("secondary", classes(strong, styles.title))}>{legend}</h2>;
  if (loaded.state === "failed")
    return (
      <Card as="section">
        {title}
        <div className={styles.failed}>
          <InlineMessage tone="error">{states.failed}</InlineMessage>
          <Button variant="secondary" size="control" onClick={retry}>
            {errors.retry}
          </Button>
        </div>
      </Card>
    );
  const recent = loaded.state === "loaded" ? toShow(loaded.value, linked) : [];
  if (recent.length === 0) return <HoldsPlace card title={title} empty={loaded.state === "loaded"} />;
  return (
    <Card>
      <ChoiceGroup className={styles.visits} ruled legend={legend}>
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
    </Card>
  );
}
