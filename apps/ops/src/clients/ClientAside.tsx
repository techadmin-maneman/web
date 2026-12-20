// The right of a client's page: the patch they wear until we have fitted them, five figures at a glance, the year
// they were born, the address their visits go to, staff's notes, and their Care person. Below a desk's width it stands beneath the tabs.

import { FigureGrid, type FigureTone } from "@maneman/ui/FigureGrid";
import { quantity } from "@maneman/web-kit/figures";
import { Panel } from "@maneman/ui/Panel";
import { shortMonth, todayInIndia } from "@maneman/web-kit/dates";
import { apiNow } from "@maneman/web-kit/clock";
import { rupees } from "@maneman/web-kit/money";
import type { ClientRecord } from "../api.ts";
import { clients } from "../content.ts";
import styles from "./client-screen.module.css";
import { hairSystemOf } from "./History.tsx";
import { paidToDate } from "./MoneyRecords.tsx";
import { AboutThem } from "./AboutThem.tsx";
import { StaffNotes } from "./StaffNotes.tsx";
import { ClientAlerts } from "./ClientAlerts.tsx";
import { CurrentPatch } from "./CurrentPatch.tsx";
import { VisitAddress } from "./VisitAddress.tsx";
import { isFittedStage } from "../lib/client-states.ts";

const copy = clients.glance;

/** A replacement past its day in the error's tone; one to come in brass; none, plain. */
function replaceTone(history: ClientRecord["history"]): FigureTone {
  const due = history.replacement_due;
  if (due === null) return "plain";
  return due.on < todayInIndia(apiNow()) ? "warning" : "attention";
}

/** Their money and visits, the hair system they wear and, beside it, when it falls due, and the free visits left. */
function Glance({ record }: { record: ClientRecord }) {
  const due = record.history.replacement_due;
  return (
    <Panel titleId="client-glance" title={copy.title}>
      <FigureGrid
        figures={[
          { label: copy.paid, value: rupees(paidToDate(record.payments)) },
          { label: copy.visits, value: quantity(record.history.visits) },
          {
            label: copy.hairSystem,
            value: hairSystemOf(record.history, isFittedStage(record.stage)),
            words: true,
          },
          {
            label: copy.replaceBy,
            // With no piece in wear the hair system says so in words, and this is a gap.
            value: due === null ? null : shortMonth(due.month),
            tone: replaceTone(record.history),
          },
          { label: copy.freeVisits, value: String(record.credits?.visits ?? 0) },
        ]}
      />
    </Panel>
  );
}

export function ClientAside(props: {
  readonly clientId: string;
  readonly record: ClientRecord;
  /** What was saved here, for the record: their address, their birth year, or the patch they wear. */
  readonly onSaved: (saved: Partial<Pick<ClientRecord, "address" | "birth_year" | "current_patch">>) => void;
}) {
  const { clientId, record, onSaved } = props;
  return (
    <aside className={styles.aside} aria-label={record.name}>
      {record.current_patch !== null && (
        <CurrentPatch
          clientId={clientId}
          current={record.current_patch}
          onSaved={(saved) => {
            onSaved({ current_patch: saved });
          }}
        />
      )}
      <Glance record={record} />
      <AboutThem
        clientId={clientId}
        birthYear={record.birth_year}
        onSaved={(year) => {
          onSaved({ birth_year: year });
        }}
      />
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
