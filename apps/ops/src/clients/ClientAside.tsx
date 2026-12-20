// The right of a client's page: the hair patch they wear, theirs or ours, three figures at a glance, their city and
// the year they were born, the address their visits go to, staff's notes, and their Care person. Below a desk's width it
// stands beneath the tabs.

import { FigureGrid } from "@maneman/ui/FigureGrid";
import { quantity } from "@maneman/web-kit/figures";
import { Panel } from "@maneman/ui/Panel";
import { rupees } from "@maneman/web-kit/money";
import type { ClientRecord } from "../api.ts";
import { clients } from "../content.ts";
import styles from "./client-screen.module.css";
import { paidToDate } from "./MoneyRecords.tsx";
import { AboutThem } from "./AboutThem.tsx";
import { StaffNotes } from "./StaffNotes.tsx";
import { ClientAlerts } from "./ClientAlerts.tsx";
import { CurrentPatch, OurPatch } from "./CurrentPatch.tsx";
import { ServiceEveryRow } from "./ServiceEveryRow.tsx";
import { VisitAddress } from "./VisitAddress.tsx";

const copy = clients.glance;

/** Their money and visits, and the free visits left. */
function Glance({ record }: { record: ClientRecord }) {
  return (
    <Panel titleId="client-glance" title={copy.title}>
      <FigureGrid
        figures={[
          { label: copy.paid, value: rupees(paidToDate(record.payments)) },
          { label: copy.visits, value: quantity(record.history.visits) },
          { label: copy.freeVisits, value: String(record.credits?.visits ?? 0) },
        ]}
      />
    </Panel>
  );
}

export function ClientAside(props: {
  readonly clientId: string;
  readonly record: ClientRecord;
  /**
   * What was saved here, for the record: their address, their city, their birth year, the patch they wear, or how often
   * they are serviced.
   */
  readonly onSaved: (
    saved: Partial<Pick<ClientRecord, "address" | "birth_year" | "city" | "current_patch" | "service_every">>,
  ) => void;
  /** Reads the record again, as their own days move the day their next service falls due. */
  readonly onChanged: () => void;
}) {
  const { clientId, record, onSaved, onChanged } = props;
  const every = (
    <ServiceEveryRow
      clientId={clientId}
      every={record.service_every}
      onSaved={(saved) => {
        onSaved({ service_every: saved });
        onChanged();
      }}
    />
  );
  return (
    <aside className={styles.aside} aria-label={record.name}>
      {record.current_patch !== null && (
        <CurrentPatch
          clientId={clientId}
          current={record.current_patch}
          every={every}
          onSaved={(saved) => {
            onSaved({ current_patch: saved });
          }}
        />
      )}
      {record.our_patch !== null && <OurPatch patch={record.our_patch} every={every} />}
      <Glance record={record} />
      <AboutThem clientId={clientId} birthYear={record.birth_year} city={record.city} onSaved={onSaved} />
      <VisitAddress
        clientId={clientId}
        address={record.address}
        onAddress={(address) => {
          onSaved({ address });
        }}
      />
      <ClientAlerts clientId={clientId} />
      <StaffNotes clientId={clientId} />
    </aside>
  );
}
