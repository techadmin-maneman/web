// What we know of the person themselves, beside their tabs: the year they were born, set where it reads, and the age it
// makes them (docs/decisions/0422-one-profile-one-timeline.md).

import { EditableRow } from "@maneman/ui/EditableRow";
import { NumberInput } from "@maneman/ui/Field";
import { NoValue } from "@maneman/ui/NoValue";
import { Panel } from "@maneman/ui/Panel";
import { apiNow } from "@maneman/web-kit/clock";
import { yearInIndia } from "@maneman/web-kit/dates";
import { wholeOf } from "@maneman/web-kit/hair-profile";
import { errorText } from "@maneman/web-kit/refusal";
import { FIRST_BIRTH_YEAR, lastBirthYear } from "@rules/policy/birth-year.ts";
import { birthYear as copy } from "../content/birth-year.ts";
import { EDITING } from "../content/common.ts";
import { useAccess } from "../lib/access.ts";
import { clientsApi } from "./clients-api.ts";
import styles from "./about-them.module.css";

export function AboutThem(props: {
  readonly clientId: string;
  readonly birthYear: number | null;
  readonly onSaved: (year: number | null) => void;
}) {
  const { clientId, birthYear, onSaved } = props;
  const mayChange = useAccess().mayCall("POST /api/clients/{id}/birth-year");
  const thisYear = yearInIndia(apiNow());
  const years = { min: FIRST_BIRTH_YEAR, max: lastBirthYear(thisYear) };
  return (
    <Panel titleId="client-about" title={copy.title}>
      <div className={styles.rows}>
        <EditableRow<string>
          item
          label={copy.label}
          words={EDITING}
          mayChange={mayChange}
          value={birthYear === null ? <NoValue /> : copy.withAge(birthYear, thisYear - birthYear)}
          start={() => (birthYear === null ? "" : String(birthYear))}
          save={async (typed) => {
            const year = wholeOf(typed, years);
            const range = copy.range(years.min, years.max);
            if (year === "invalid") return range;
            if (year === birthYear) return null;
            const answer = await clientsApi.setBirthYear(clientId, year);
            if (!answer.ok) return errorText({ ...copy.errors, birth_year: range }, answer);
            onSaved(answer.body.birth_year);
            return null;
          }}
        >
          {(control, typed, type) => (
            <NumberInput
              {...control}
              type="text"
              width="figure"
              inputMode="numeric"
              maxLength={4}
              value={typed}
              onChange={(event) => {
                type(event.target.value);
              }}
            />
          )}
        </EditableRow>
      </div>
    </Panel>
  );
}
