// The package a client is on, on their record (docs/decisions/0211-packages.md): the one they booked or ops chose,
// else their consultation's recommendation, changed where it reads (docs/decisions/0212-editing-in-place.md), as at a
// replacement. Their next service visit and replacement follow it from then.

import { Panel } from "@maneman/ui/Panel";
import { ValueRow } from "@maneman/ui/ValueRow";
import { errorText } from "@maneman/web-kit/refusal";
import type { ClientRecord } from "../api.ts";
import { clients } from "../content.ts";
import { useAccess } from "../lib/access.ts";
import { clientsApi } from "./clients-api.ts";

const copy = clients.package;

/** The package by its name, or as the consultation recommended it until they are put on one. */
const shownOf = (current: { readonly name: string; readonly chosen: boolean }) =>
  current.chosen ? current.name : copy.recommended(current.name);

export function ClientPackage(props: {
  readonly clientId: string;
  readonly record: ClientRecord;
  readonly onChanged: () => Promise<void>;
}) {
  const { record } = props;
  const mayChange = useAccess().mayCall("POST /api/clients/{id}/package");
  const current = record.package;
  const isChosen = current?.chosen === true;
  return (
    <Panel titleId="client-package" title={copy.title}>
      <ValueRow
        kind="choice"
        label={copy.label}
        mayChange={mayChange && record.packages.length > 0}
        value={current?.code ?? record.packages[0]?.code ?? ""}
        shown={current === null ? copy.none : shownOf(current)}
        choices={record.packages.map((each) => [each.code, each.name] as const)}
        isNew={!isChosen}
        undo={isChosen ? undefined : false}
        save={async (code) => {
          const answer = await clientsApi.setPackage(props.clientId, code);
          if (!answer.ok) return errorText(copy.errors, answer);
          await props.onChanged();
          return null;
        }}
        rereads
      />
    </Panel>
  );
}
