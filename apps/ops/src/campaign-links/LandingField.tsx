// The page a new campaign link sends its visitor to, chosen once as it is made
// (docs/decisions/0351-a-campaign-links-landing.md).

import { SelectField } from "@maneman/ui/FieldRows";
import form from "@maneman/ui/forms.module.css";
import { campaignLinks as copy } from "../content/campaign-links.ts";
import type { CampaignLink } from "./campaign-links-api.ts";

export type Landing = CampaignLink["landing"];

const LANDINGS: readonly Landing[] = [
  "book",
  "home",
  "try",
  "range",
  "essential",
  "active",
  "natural",
  "celebrity",
  "areas",
];

/** Lands on: chosen once, as the link is made; an Areas page only for a link with a city. */
export function LandingField(props: {
  value: Landing;
  error: string | null;
  areas: boolean;
  onChange: (landing: Landing) => void;
}) {
  const offered = props.areas ? LANDINGS : LANDINGS.filter((each) => each !== "areas");
  return (
    <SelectField
      className={form.field}
      label={copy.landing}
      hint={copy.landingHint}
      value={props.value}
      choices={offered.map((each) => [each, copy.landings[each]] as const)}
      error={props.error}
      onChange={(landing) => {
        const chosen = offered.find((each) => each === landing);
        if (chosen !== undefined) props.onChange(chosen);
      }}
    />
  );
}
