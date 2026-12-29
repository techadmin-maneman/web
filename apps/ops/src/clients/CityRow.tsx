// The city a person is in, set where it reads on their page (docs/decisions/0424-a-city-with-no-pincode.md): any in
// India, found by its name, ours first. One we do not serve puts them on its waitlist, and the row says so before it is
// saved and after. Their address, where we go, wins over it, so with one it only reads.

import { Badge } from "@maneman/ui/Badge";
import { EditableRow, HANDED_ON } from "@maneman/ui/EditableRow";
import { lazyScreen } from "@maneman/ui/lazyScreen";
import { NoValue } from "@maneman/ui/NoValue";
import { PanelLoading } from "@maneman/ui/States";
import { errorText } from "@maneman/web-kit/refusal";
import { ELSEWHERE } from "@rules/policy/leads.ts";
import { Suspense } from "react";
import type { ClientRecord } from "../api.ts";
import { clientCity as copy } from "../content/client-city.ts";
import { EDITING } from "../content/common.ts";
import { useAccess } from "../lib/access.ts";
import { typeLook } from "@maneman/ui/type";
import { classes } from "@maneman/ui/classes";
import styles from "./city-row.module.css";
import { clientsApi } from "./clients-api.ts";
import type { CityDraft } from "./FindCity.tsx";
import { STATE_TONES } from "../lib/state-tones.ts";

type City = ClientRecord["city"];

const FindCity = lazyScreen(() => import("./FindCity.tsx").then((module) => module.FindCity));

const NOT_CHOSEN: CityDraft = { text: "", chosen: null };

/** Beneath the city: that their address gives it, or that they wait for it and whether they will hear. */
function Beneath({ city }: { readonly city: City }) {
  if (city.by_address) return <span className={typeLook("secondary", styles.beneath)}>{copy.byAddress}</span>;
  if (!city.on_waitlist) {
    const byPincode = city.name !== null && city.waits_by_pincode_in.includes(city.name);
    return byPincode ? <span className={typeLook("secondary", styles.beneath)}>{copy.waits}</span> : null;
  }
  if (city.hears_of_launches)
    return (
      <span className={typeLook("secondary", classes(styles.beneath, styles.hears))}>
        {copy.waits}
        <span className={styles.dot}>{" · "}</span>
        <span>{copy.optedIn}</span>
      </span>
    );
  return (
    <span className={typeLook("secondary", styles.beneath)}>
      {copy.waits} <Badge tone={STATE_TONES.client.no_consent}>{copy.noConsent}</Badge>
    </span>
  );
}

export function CityRow(props: {
  readonly clientId: string;
  readonly city: City;
  readonly onSaved: (city: City) => void;
}) {
  const { city } = props;
  const mayChange = useAccess().mayCall("POST /api/clients/{id}/city");
  const name = city.name ?? (city.set === ELSEWHERE ? copy.elsewhere : <NoValue />);
  return (
    <EditableRow<CityDraft>
      item
      label={copy.label}
      words={EDITING}
      mayChange={mayChange && !city.by_address}
      now={name}
      value={
        <>
          {name}
          <Beneath city={city} />
        </>
      }
      start={() => NOT_CHOSEN}
      save={async ({ chosen }) => {
        // A name typed and not chosen is none yet: it is asked for, never taken for the city they were in.
        if (chosen === null) return copy.errors.city;
        // The same city again is nothing to send, unless it would put them on a waitlist they are not on.
        if (chosen.name === city.set && (!chosen.waits || city.on_waitlist)) return HANDED_ON;
        const answer = await clientsApi.setCity(props.clientId, chosen.name);
        if (!answer.ok) return errorText(copy.errors, answer);
        props.onSaved(answer.body);
        return null;
      }}
      // Their place on a waitlist would come back at its end.
      undo={false}
      tall
    >
      {(control, draft, setDraft) => (
        <Suspense
          fallback={
            <div className={styles.coming}>
              <PanelLoading />
            </div>
          }
        >
          <FindCity
            control={control}
            draft={draft}
            onDraft={setDraft}
            hears={city.hears_of_launches}
            waitsIn={
              city.on_waitlist && city.set !== null ? [...city.waits_by_pincode_in, city.set] : city.waits_by_pincode_in
            }
          />
        </Suspense>
      )}
    </EditableRow>
  );
}
