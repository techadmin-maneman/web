// The people behind a count on the Marketing page (./Brought.tsx), in a drawer: each by name, a way to their page,
// where they stand with Cohorts' own marks and words (../cohorts/standing.tsx), and the day they joined.

import type { DayRange } from "@maneman/ui/calendar-days";
import { EmptyState } from "@maneman/ui/EmptyState";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { RowHead } from "@maneman/ui/RowHead";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { CellDetail, Table, TableScroll } from "@maneman/ui/Table";
import { TextLink } from "@maneman/ui/TextLink";
import { useLoad } from "@maneman/ui/useLoad";
import { indiaDate } from "@maneman/web-kit/dates";
import { plainDay } from "@maneman/web-kit/plain-date";
import { useCallback } from "react";
import { Mark } from "../cohorts/index.ts";
import { marketing as copy } from "../content/marketing.ts";
import { calledOf } from "../lib/called.ts";
import { stepWords } from "../lib/lead-standing.ts";
import { personPath } from "../route.ts";
import { marketingApi, type MarketingPerson, type PeopleStep } from "./marketing-api.ts";

const words = copy.people;

/** What was pressed: the row, the step, its name and how many it said. */
export interface Asked {
  readonly path: string;
  readonly step: PeopleStep;
  readonly name: string;
  readonly n: number;
}

/** What of their step the mark does not say, in Cohorts' words: nothing for someone new or not yet contacted. */
function stepOf({ status, step }: MarketingPerson): string | null {
  if (status === "not_contacted" || status === "dont_contact" || status === "lost" || step === "new") return null;
  return stepWords({ step, visit: null });
}

function Person({ person }: { person: MarketingPerson }) {
  return (
    <tr>
      <RowHead>
        <TextLink compact href={personPath(person.id)}>
          {calledOf(person.name, person.mobile)}
        </TextLink>
        {person.place !== null && <CellDetail>{person.place}</CellDetail>}
      </RowHead>
      <td>
        <Mark status={person.status} step={stepOf(person)} />
      </td>
      <td>{plainDay(indiaDate(person.joined_at))}</td>
    </tr>
  );
}

export function MarketingPeople(props: { asked: Asked; range: DayRange; joined: string; onClose: () => void }) {
  const { asked, range, joined, onClose } = props;
  const read = useCallback(() => marketingApi.people(range, asked.path, asked.step), [range, asked]);
  const [loaded, retry] = useLoad(read, `marketing-people ${range.from} ${range.to} ${asked.path} ${asked.step}`);
  const body = () => {
    if (loaded.state === "loading") return <PanelLoading />;
    if (loaded.state === "failed") return <PanelFailed onRetry={retry} requestId={loaded.requestId} />;
    if (loaded.value.people.length === 0) return <EmptyState look="panel" line={words.none} />;
    return (
      <TableScroll labelledBy="who">
        <Table>
          <thead>
            <tr>
              <th scope="col">{words.name}</th>
              <th scope="col">{words.status}</th>
              <th scope="col">{words.joined}</th>
            </tr>
          </thead>
          <tbody>
            {loaded.value.people.map((person) => (
              <Person key={person.id} person={person} />
            ))}
          </tbody>
        </Table>
      </TableScroll>
    );
  };
  // The count pressed holds people since erased, whom the list leaves out: once some are listed, the title counts those.
  const listed = loaded.state === "loaded" ? loaded.value.people.length : 0;
  const n = listed > 0 ? listed : asked.n;
  return (
    <FormDrawer titleId="who" title={words.title(n, asked.step, asked.name)} sub={joined} onClose={onClose}>
      {body()}
    </FormDrawer>
  );
}
