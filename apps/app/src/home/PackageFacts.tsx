// A hair system's three facts in a row, as the four hair systems compared draw them (./HairSystemsScreen.tsx) and the
// replacement's choice of hair system repeats them (../booking/steps/TierStep.tsx): what it costs, how long it lasts,
// and its service and how often; beneath them, the price in its parts. GST is said once on the screen, not here
// (docs/decisions/0361-prices-after-the-consultation.md). Before the client's consultation there is no price, and the
// service says how often alone.

import { DescriptionList } from "@maneman/ui/DescriptionList";
import { rupees } from "@maneman/web-kit/money";
import type { Price, PriceParts } from "../api.ts";
import { hairSystems } from "../content.ts";
import { typeLook } from "@maneman/ui/type";
import styles from "./hair-systems.module.css";

function serviceFact(service: Price | null, everyDays: number) {
  const copy = hairSystems;
  if (service === null) return { term: copy.service, details: copy.everyAlone(everyDays) };
  return {
    term: copy.service,
    details: (
      <>
        {rupees(service.amount)}
        <span className={typeLook("caption", styles.per)}>{copy.every(everyDays)}</span>
      </>
    ),
  };
}

export function PackageFacts(props: {
  /** What the price is of: a first fit, or a replacement. */
  priceTerm: string;
  price: Price | null;
  /** The price's hair system and service visit; null where it has none. */
  parts: PriceParts | null;
  months: number;
  service: Price | null;
  everyDays: number;
  /** Inside a choice card's label, which holds words alone. */
  inLabel?: boolean;
}) {
  const copy = hairSystems;
  const { parts } = props;
  return (
    <>
      <DescriptionList
        layout="row"
        inLabel={props.inLabel}
        className={styles.facts}
        items={[
          ...(props.price === null ? [] : [{ term: props.priceTerm, details: rupees(props.price.amount) }]),
          { term: copy.lasts, details: copy.months(props.months) },
          serviceFact(props.service, props.everyDays),
        ]}
      />
      {parts !== null && (
        <span className={typeLook("caption", styles.parts)}>
          {copy.parts(rupees(parts.hair_system.amount), rupees(parts.service_visit.amount))}
        </span>
      )}
    </>
  );
}
