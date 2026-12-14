// A cohort's members to call rather than message (docs/decisions/0367-messaging-a-cohort.md): those who let us contact
// them, or only tried a look on and never asked us not to, and never turned our WhatsApp off, each with their number. A
// call is about their own business with us, never a sales pitch (India's telemarketing rules), and the list says so first.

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
import { useId } from "react";
import { hasName } from "@rules/lib/person-name.ts";
import { clients } from "../content/clients.ts";
import { cohorts as words } from "../content/cohorts.ts";
import { OpsLink } from "../frame/Shell.tsx";
import { calledOf } from "../lib/called.ts";
import { phoneWords } from "../lib/phone.ts";
import { clientPath } from "../route.ts";
import type { CohortCall, CohortCallsAnswer } from "./cohorts-api.ts";
import { foundBy } from "../lib/found-by.ts";
import styles from "./cohorts.module.css";

const copy = words.calls;

/** Who is on the list: clients, or people who have not booked yet. */
export interface CohortCallList {
  /** What a call to them may be about, said before the list. */
  readonly rule: string;
  readonly columns: { readonly name: string; readonly mobile: string; readonly city: string };
  readonly find: string;
  /** Kept the same while its cohort is open, since it is read again when it changes. */
  readonly read: () => Promise<CohortCallsAnswer>;
}

const nameOf = (call: CohortCall): string => calledOf(call.name, call.mobile);

const columnsOf = (heads: CohortCallList["columns"]): readonly Column<CohortCall>[] => [
  { label: heads.name, sort: nameOf },
  { label: heads.mobile },
  { label: heads.city, sort: (call) => call.city ?? "", choice: (call) => call.city ?? "" },
];

function CallsTable(props: { calls: readonly CohortCall[]; list: CohortCallList; titleId: string }) {
  const { calls, list, titleId } = props;
  const view = useTableView(calls, columnsOf(list.columns), { search: (call) => foundBy(call.name, call.mobile) });
  if (calls.length === 0) return <EmptyState look="panel" line={copy.none} />;
  return (
    <>
      <Narrowing view={view} label={list.find} />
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
                      {nameOf(call)}
                    </OpsLink>
                  </RowHead>
                  <td>
                    <TextLink
                      compact
                      href={`tel:${call.mobile}`}
                      aria-label={hasName(call.name) ? clients.callLabel(call.name, mobile) : copy.call(mobile)}
                    >
                      {mobile}
                    </TextLink>
                  </td>
                  <td>{call.city ?? <NoValue />}</td>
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

export function CohortCalls({ list }: { readonly list: CohortCallList }) {
  const [loaded, retry] = useLoad(list.read);
  const heading = useFocusOnMount<HTMLHeadingElement>();
  const titleId = useId();
  return (
    <>
      <h3 className={typeLook("title-4", styles.callsTitle)} id={titleId} ref={heading} tabIndex={-1}>
        {copy.open}
      </h3>
      <Notice>{list.rule}</Notice>
      {loaded.state === "loading" && <PanelLoading />}
      {loaded.state === "failed" && <PanelFailed onRetry={retry} requestId={loaded.requestId} />}
      {loaded.state === "loaded" && <CallsTable calls={loaded.value.calls} list={list} titleId={titleId} />}
    </>
  );
}
