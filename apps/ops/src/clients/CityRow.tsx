// The city a client is in, set where it reads on a lead's page and in Edit client (docs/decisions/0413-leads-for-growth.md):
// one of ours, or somewhere else. Their address, where we go, wins over it, so with one it only reads.

import { ChoiceRow, ReadRow } from "@maneman/ui/RecordRows";
import { SelectField } from "@maneman/ui/FieldRows";
import { errorText } from "@maneman/web-kit/refusal";
import { ELSEWHERE } from "@rules/policy/leads.ts";
import type { ClientRecord } from "../api.ts";
import { clientCity as copy } from "../content/client-city.ts";
import { useAccess } from "../lib/access.ts";
import { clientsApi } from "./clients-api.ts";

export type City = ClientRecord["city"];

/** What the choice holds: the one set, else the one we know, else nothing. */
export const cityChosen = (city: City): string => city.set ?? city.name ?? "";

/** The cities that may be set, what is known first where it is none of them, and somewhere else last. */
function cityChoices(city: City): readonly (readonly [string, string])[] {
  const chosen = cityChosen(city);
  const known = chosen === "" || chosen === ELSEWHERE || city.choices.includes(chosen) ? [] : [chosen];
  return [
    ...(chosen === "" ? [["", copy.notKnown] as const] : []),
    ...[...known, ...city.choices].map((name) => [name, name] as const),
    [ELSEWHERE, copy.elsewhere],
  ];
}

export function CityRow(props: {
  readonly clientId: string;
  readonly city: City;
  readonly onSaved: (city: City) => void;
}) {
  const { city } = props;
  const mayChange = useAccess().mayCall("POST /api/clients/{id}/city");
  if (city.by_address || !mayChange) {
    const elsewhere = city.set === ELSEWHERE ? copy.elsewhere : copy.notKnown;
    return <ReadRow label={copy.label} value={city.name ?? elsewhere} />;
  }
  return (
    <ChoiceRow
      label={copy.label}
      mayChange
      value={cityChosen(city)}
      choices={cityChoices(city)}
      save={async (chosen) => {
        if (chosen === cityChosen(city)) return null;
        const answer = await clientsApi.setCity(props.clientId, chosen);
        if (!answer.ok) return errorText(copy.errors, answer);
        props.onSaved(answer.body);
        return null;
      }}
    />
  );
}

/** The same in a form; with an address, its city, which only reads. */
export function CityField(props: {
  readonly city: City;
  readonly value: string;
  readonly error: string | null;
  readonly onChange: (city: string) => void;
}) {
  const { city } = props;
  return (
    <SelectField
      label={copy.label}
      error={props.error}
      value={props.value}
      choices={cityChoices(city)}
      onChange={props.onChange}
    />
  );
}
