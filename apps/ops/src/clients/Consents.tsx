// The client's consents, read only: ops can never grant one (src/routes/ops/client-consents.ts). The fourth column is
// where each was given (docs/decisions/0094-where-a-consent-was-given.md). Beneath them, erasing the client, for a
// request made outside the app.

import { typeLook } from "@maneman/ui/type";
import form from "@maneman/ui/forms.module.css";
import { Panel } from "@maneman/ui/Panel";
import { TextLink } from "@maneman/ui/TextLink";
import { columnWidth, Table, type ColumnWidth } from "@maneman/ui/Table";
import { useLoad } from "@maneman/ui/useLoad";
import { longDate } from "@maneman/web-kit/dates";
import { keptWhole } from "@maneman/web-kit/kept-whole";
import { useCallback, type ReactNode } from "react";
import { type Consent, type UsageChoice } from "../api.ts";
import { clients } from "../content.ts";
import { useAccess } from "../lib/access.ts";
import { PanelLoading, PanelFailed } from "@maneman/ui/States";
import styles from "./consents.module.css";
import { Erase } from "./Erase.tsx";
import { clientsApi } from "./clients-api.ts";
import { NoValue } from "@maneman/ui/NoValue";

const copy = clients.consents;

/** The table's columns, in the board's order. */
const COLUMNS = ["purpose", "state", "date", "source"] as const;
const WIDTHS: Readonly<Partial<Record<(typeof COLUMNS)[number], ColumnWidth>>> = {
  state: "count",
  date: "short",
  source: "short",
};

/** A visit's own photographs are part of the service and need no consent, so their row would only mislead. */
const UNASKED: ReadonlySet<Consent["purpose"]> = new Set(["photos_own_record"]);

/** Where the consent was given; the board's dash for one never given, and "Not recorded" where nothing says. */
function sourceOf(consent: Consent): ReactNode {
  if (consent.state === "not_given") return <NoValue />;
  if (consent.source === null) return copy.notRecorded;
  return copy.sources[consent.source];
}

/** The board marks a withdrawn consent in red and one never given in the quiet ink. */
const TONE: Readonly<Record<Consent["state"], string>> = {
  given: "",
  withdrawn: styles.withdrawn ?? "",
  not_given: styles.quiet ?? "",
};

function ConsentRow({ consent }: { consent: Consent }) {
  return (
    <tr>
      <th scope="row">{copy.purposes[consent.purpose]}</th>
      <td className={TONE[consent.state]}>{copy.states[consent.state]}</td>
      <td className={styles.quiet}>{consent.at === null ? <NoValue /> : keptWhole(longDate(consent.at))}</td>
      <td className={styles.quiet}>{sourceOf(consent)}</td>
    </tr>
  );
}

/** Measuring their use of the app: on until they turn it off in the app's profile, the only place it is changed. */
function UsageRow({ usage }: { usage: UsageChoice }) {
  return (
    <tr>
      <th scope="row">{copy.usage.purpose}</th>
      <td className={usage.measured ? undefined : styles.withdrawn}>
        {usage.measured ? copy.usage.on : copy.usage.off}
      </td>
      <td className={styles.quiet}>{usage.at === null ? clients.unknown : longDate(usage.at)}</td>
      <td className={styles.quiet}>{usage.at === null ? clients.unknown : copy.sources.app_profile}</td>
    </tr>
  );
}

/** Everything held about the client, as their app downloads it, for Care to send them when they ask. */
function ExportData({ clientId }: { clientId: string }) {
  if (!useAccess().mayCall("GET /api/clients/{id}/export.html")) return null;
  return (
    <p className={typeLook("body", styles.deletion)}>
      <TextLink tight href={`/api/clients/${clientId}/export.html`}>
        {copy.exportData}
      </TextLink>
    </p>
  );
}

export function Consents({ clientId, name, onErased }: { clientId: string; name: string; onErased: () => void }) {
  const load = useCallback(() => clientsApi.clientConsents(clientId), [clientId]);
  const [loaded, retry] = useLoad(load);

  if (loaded.state === "loading") return <PanelLoading />;
  if (loaded.state === "failed") return <PanelFailed onRetry={retry} requestId={loaded.requestId} />;

  const { consents, deletion, usage } = loaded.value;
  return (
    <Panel titleId="client-consents" title={copy.title}>
      <Table>
        <thead>
          <tr>
            {COLUMNS.map((column) => (
              <th key={column} scope="col" className={columnWidth(WIDTHS[column])}>
                {copy.columns[column]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {consents
            .filter((consent) => !UNASKED.has(consent.purpose))
            .map((consent) => (
              <ConsentRow key={consent.purpose} consent={consent} />
            ))}
          <UsageRow usage={usage} />
        </tbody>
      </Table>
      <div className={form.group}>
        {deletion !== null && (
          <p className={typeLook("body", styles.deletion)}>
            {copy.deletion[deletion.state](longDate(deletion.requested_at))}
          </p>
        )}
        <ExportData clientId={clientId} />
        <Erase clientId={clientId} name={name} requested={deletion?.state === "requested"} onErased={onErased} />
      </div>
    </Panel>
  );
}
