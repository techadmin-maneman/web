// A cohort's members to call rather than message (docs/decisions/0367-messaging-a-cohort.md): those who let us contact
// them and never turned our WhatsApp off, each with their number. A call is about their own visit, quote or problem,
// never a sales pitch (India's telemarketing rules), and the list says so first.

import { BackButton } from "@maneman/ui/CancelButton";
import { EmptyState } from "@maneman/ui/EmptyState";
import { NoValue } from "@maneman/ui/NoValue";
import { Notice } from "@maneman/ui/Notice";
import { RowHead } from "@maneman/ui/RowHead";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { Table, TableScroll } from "@maneman/ui/Table";
import { Narrowing, SortHeads, TableEnd } from "@maneman/ui/TableTools";
import { TextLink, textLinkLook } from "@maneman/ui/TextLink";
import { typeLook } from "@maneman/ui/type";
import { useFocusOnMount } from "@maneman/ui/useFocusOnMount";
import { useLoad } from "@maneman/ui/useLoad";
import { useTableView, type Column } from "@maneman/ui/useTableView";
import { useCallback, useId } from "react";
import form from "@maneman/ui/forms.module.css";
import { clients } from "../content/clients.ts";
import { cohorts as words } from "../content/cohorts.ts";
import { OpsLink } from "../frame/Shell.tsx";
import { phoneWords } from "../lib/phone.ts";
import { clientPath } from "../route.ts";
import { cohortsApi, type CohortCall } from "./cohorts-api.ts";
import styles from "./cohorts.module.css";

const copy = words.calls;

const COLUMNS: readonly Column<CohortCall>[] = [
  { label: copy.columns.name, sort: (call) => call.name },
  { label: copy.columns.city, sort: (call) => call.city ?? "", choice: (call) => call.city ?? "" },
  { label: copy.columns.mobile },
];

function CallsTable({ calls, titleId }: { calls: readonly CohortCall[]; titleId: string }) {
  const view = useTableView(calls, COLUMNS, { search: (call) => call.name });
  if (calls.length === 0) return <EmptyState look="panel" line={copy.none} />;
  return (
    <>
      <Narrowing view={view} label={words.members.find} />
      <TableScroll labelledBy={titleId}>
        <Table className={styles.calls}>
          <thead>
            <tr>
              <SortHeads view={view} />
            </tr>
          </thead>
          <tbody>
            {view.shown.map((call) => {
              const mobile = phoneWords(call.mobile);
              return (
                <tr key={call.id}>
                  <RowHead>
                    <OpsLink className={textLinkLook({ compact: true })} to={clientPath(call.id, "visits")}>
                      {call.name}
                    </OpsLink>
                  </RowHead>
                  <td>{call.city ?? <NoValue />}</td>
                  <td>
                    <TextLink compact href={`tel:${call.mobile}`} aria-label={clients.callLabel(call.name, mobile)}>
                      {mobile}
                    </TextLink>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      </TableScroll>
      <TableEnd view={view} />
    </>
  );
}

export function CohortCalls(props: { readonly cohortId: number; readonly onBack: () => void }) {
  const read = useCallback(() => cohortsApi.calls(props.cohortId), [props.cohortId]);
  const [loaded, retry] = useLoad(read);
  const heading = useFocusOnMount<HTMLHeadingElement>();
  const titleId = useId();
  return (
    <>
      <h3 className={typeLook("title-4", styles.callsTitle)} id={titleId} ref={heading} tabIndex={-1}>
        {copy.open}
      </h3>
      <Notice>{copy.rule}</Notice>
      {loaded.state === "loading" && <PanelLoading />}
      {loaded.state === "failed" && <PanelFailed onRetry={retry} requestId={loaded.requestId} />}
      {loaded.state === "loaded" && <CallsTable calls={loaded.value.calls} titleId={titleId} />}
      <div className={form.recordFoot}>
        <BackButton onClick={props.onBack} />
      </div>
    </>
  );
}
