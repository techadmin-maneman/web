// How often a client is serviced, under Next due on their hair patch card: their own days where set, else their
// package's (docs/decisions/0429-a-clients-own-service-interval.md). Left empty, it follows the package.

import { EditableRow } from "@maneman/ui/EditableRow";
import { NumberInput } from "@maneman/ui/Field";
import { wholeOf } from "@maneman/web-kit/hair-profile";
import { errorText } from "@maneman/web-kit/refusal";
import { SERVICE_EVERY_DAYS } from "@rules/policy/packages.ts";
import type { ClientRecord } from "../api.ts";
import { EDITING } from "../content/common.ts";
import { serviceEvery as copy } from "../content/service-every.ts";
import { useAccess } from "../lib/access.ts";
import { clientsApi } from "./clients-api.ts";
import styles from "./clients.module.css";

type ServiceEvery = ClientRecord["service_every"];

export function ServiceEveryRow(props: {
  readonly clientId: string;
  readonly every: ServiceEvery;
  readonly onSaved: (every: ServiceEvery) => void;
}) {
  const { clientId, every, onSaved } = props;
  const mayChange = useAccess().mayCall("POST /api/clients/{id}/service-every");
  const limits = { min: SERVICE_EVERY_DAYS.min, max: every.most };
  const range = copy.range(limits.min, limits.max);
  return (
    <div className={styles.serviceEvery}>
      <EditableRow<string>
        item
        label={copy.label}
        words={EDITING}
        mayChange={mayChange}
        value={every.own === null ? copy.theirPackages(every.package) : copy.own(every.own, every.package)}
        unit={copy.unit}
        start={() => (every.own === null ? "" : String(every.own))}
        save={async (typed) => {
          const days = wholeOf(typed, limits);
          if (days === "invalid") return range;
          if (days === every.own) return null;
          const answer = await clientsApi.setServiceEvery(clientId, days);
          if (!answer.ok) return errorText({ ...copy.errors, days: range }, answer);
          onSaved(answer.body);
          return null;
        }}
      >
        {(control, typed, type) => (
          <NumberInput
            {...control}
            type="text"
            width="figure"
            inputMode="numeric"
            maxLength={2}
            placeholder={String(every.package)}
            value={typed}
            onChange={(event) => {
              type(event.target.value);
            }}
          />
        )}
      </EditableRow>
    </div>
  );
}
