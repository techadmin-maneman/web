// The page a new campaign link sends its visitor to, chosen once as it is made
// (docs/decisions/0351-a-campaign-links-landing.md).

import { SelectField } from "@maneman/ui/FieldRows";
import form from "@maneman/ui/forms.module.css";
import { campaignLinks as copy } from "../content/campaign-links.ts";
import type { CampaignLink } from "./campaign-links-api.ts";

export type Landing = CampaignLink["landing"];

const LANDINGS: readonly Landing[] = ["book", "home", "try", "areas"];

/** Lands on: chosen once, as the link is made. */
export function LandingField(props: { value: Landing; error: string | null; onChange: (landing: Landing) => void }) {
  return (
    <SelectField
      className={form.field}
      label={copy.landing}
      hint={copy.landingHint}
      value={props.value}
      choices={LANDINGS.map((each) => [each, copy.landings[each]] as const)}
      error={props.error}
      onChange={(landing) => {
        const chosen = LANDINGS.find((each) => each === landing);
        if (chosen !== undefined) props.onChange(chosen);
      }}
    />
  );
}
