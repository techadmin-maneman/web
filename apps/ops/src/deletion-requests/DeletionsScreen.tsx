// Requests › Deletion requests a client made in their app, decided here (docs/decisions/0049-dpdp.md; the runbook's
// Erasure within the day). A row each, as the redesign draws them, its decision opened in a drawer. An erasure cannot be
// undone, so erasing takes two steps, the second offered only once ops confirm the request with the client on their
// own number. The API refuses while a visit is booked or a payment held, and says which.

import { errorText } from "@maneman/web-kit/refusal";
import { textLinkLook } from "@maneman/ui/TextLink";
import { CaseHead, caseNameLook } from "@maneman/ui/CaseHead";
import { Button, RowButton } from "@maneman/ui/Button";
import { useLoad } from "@maneman/ui/useLoad";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { indiaDate, longDate } from "@maneman/web-kit/dates";
import { Fragment, useEffect, useRef, useState } from "react";
import { CheckLine } from "@maneman/ui/CheckPanel";
import { EmptyState } from "@maneman/ui/EmptyState";
import { Drawer } from "@maneman/ui/Drawer";
import { Panel } from "@maneman/ui/Panel";
import {
  ACTIONS,
  columnWidth,
  type ColumnWidth,
  RowActions,
  RowHead,
  RowOpener,
  Table,
  TableScroll,
} from "@maneman/ui/Table";
import { Narrowing, TableEnd } from "@maneman/ui/TableTools";
import { useTableView } from "@maneman/ui/useTableView";
import { Toast } from "@maneman/ui/Toast";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { rowId, useTargetRow } from "@maneman/ui/target";
import { useHeaderSub } from "../frame/PageHead.tsx";
import { useHeadingAfter } from "../lib/heading-after.ts";
import { type DeletionRequest } from "../api.ts";
import { Reach } from "../clients/index.ts";
import { OpsLink } from "../frame/Shell.tsx";
import { deletions } from "../content/decisions.ts";
import { useAccess } from "../lib/access.ts";
import { Left } from "../lib/Left.tsx";
import { heardOfAdd } from "../lib/may-be-in.ts";
import { phoneWords } from "../lib/phone.ts";
import { forgetClient } from "../lib/client-search.ts";
import { clientPath } from "../route.ts";
import { PanelWaits } from "../lib/PanelWaits.tsx";
import shared from "./erasure.module.css";
import styles from "./deletions-screen.module.css";
import { Choices, RejectReason, type Choice } from "./DeletionDecision.tsx";
import { EraseStep } from "./EraseStep.tsx";
import { Refusal } from "@maneman/ui/Refusal";
import { deletionRequestsApi } from "./deletion-requests-api.ts";
import { apiNow } from "@maneman/web-kit/clock";
import { plainDay } from "@maneman/web-kit/plain-date";

const copy = deletions.queue;

/** The requests' columns by what each holds: the client, when they asked, the day to decide by, what to settle first
 * and the decision. */
const WIDTHS: readonly (ColumnWidth | undefined)[] = [undefined, "amount", "amount", "state", "state"];
/** A row's kind in its id, as a task's link names it: "request-…". */
const ROW = "request";

interface RequestProps {
  readonly request: DeletionRequest;
  readonly now: Date;
  /** Whether the person's access lets them delete the account or reject the request. */
  readonly mayDecide: boolean;
  /** Opened from a row's Erase or Keep, that step is asked at once. */
  readonly start: Choice | null;
  readonly onDecided: (choice: Choice) => void;
}

/**
 * What to read before erasing them: a visit they have booked since, which may mean they want to stay, and what must be
 * settled first.
 */
const readFirst = (request: DeletionRequest) => [
  ...(request.booked_since === null ? [] : [copy.bookedSince(longDate(request.booked_since))]),
  ...(request.settle_first === null
    ? []
    : [
        <Fragment key={request.settle_first}>
          {copy.errors[request.settle_first]}
          <SettleOn personId={request.person_id} code={request.settle_first} />
        </Fragment>,
      ]),
];

/** When the client asked, on which number, and what to read before erasing them. */
const Asked = ({ request }: { request: DeletionRequest }) =>
  [copy.requested(phoneWords(request.mobile), plainDay(indiaDate(request.requested_at))), ...readFirst(request)].map(
    (line, at) => <p key={at}>{line}</p>,
  );

function Request({ request, now, mayDecide, start, onDecided }: RequestProps) {
  const [asking, setAsking] = useState<Choice | null>(start);
  const [refused, setRefused] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [sending, once] = useOneAtATime();
  const openers = { delete: useRef<HTMLButtonElement>(null), reject: useRef<HTMLButtonElement>(null) };

  /** Null once decided, or why not, in words. */
  const decide = async (choice: Choice) => {
    setRefused(null);
    // Rejecting keeps the account and needs a reason; deleting sends the field as null.
    const answer = heardOfAdd(
      await deletionRequestsApi.decideDeletion(request.id, choice, choice === "reject" ? reason.trim() : null),
    );
    if (answer.ok) {
      onDecided(choice);
      return null;
    }
    setRefused(answer.code);
    return errorText(copy.errors, { code: answer.code });
  };
  const reject = () =>
    once(async () => {
      if ((await decide("reject")) !== null) setAsking(null);
    });

  /** Back to the list, and the keyboard back to the button that asked, rather than to the top of the page. */
  const listed = (from: Choice) => {
    setAsking(null);
    setRefused(null);
    requestAnimationFrame(() => openers[from].current?.focus());
  };

  return (
    <>
      <CaseHead
        title={
          <OpsLink className={caseNameLook} to={clientPath(request.person_id, "consents")}>
            {request.name}
          </OpsLink>
        }
        end={<Left due={request.due} now={now} />}
        sub={<Asked request={request} />}
      />
      <Reach name={request.name} mobile={request.mobile} />
      {asking === "delete" && (
        <EraseStep
          yes={copy.confirm(request.name)}
          body={
            <>
              {readFirst(request).map((line, at) => (
                <CheckLine key={at}>{line}</CheckLine>
              ))}
              {copy.warning}
            </>
          }
          lists
          checks={[copy.checked, copy.chatDeleted]}
          sending={copy.deleting}
          settle={refused !== null && <SettleOn personId={request.person_id} code={refused} />}
          onErase={() => decide("delete")}
          onCancel={() => {
            listed("delete");
          }}
        />
      )}
      {asking === "reject" && (
        <RejectReason
          reason={reason}
          sending={sending}
          onReason={setReason}
          onReject={() => void reject()}
          onCancel={() => {
            listed("reject");
          }}
        />
      )}
      {asking === null && mayDecide && <Choices name={request.name} openers={openers} onAsk={setAsking} />}
      {asking === null && refused !== null && (
        <Refusal className={shared.error} said={errorText(copy.errors, { code: refused })}>
          <SettleOn personId={request.person_id} code={refused} />
        </Refusal>
      )}
    </>
  );
}

/** The client's tab where what the refusal names is settled: the visit to cancel, or the refund to see through. */
const SETTLED_ON: Readonly<Record<string, "visits" | "payments">> = {
  visit_booked: "visits",
  payment_held: "payments",
};

function SettleOn({ personId, code }: { personId: string; code: string }) {
  const tab = SETTLED_ON[code];
  if (tab === undefined) return null;
  return (
    <>
      {" "}
      <OpsLink className={textLinkLook({ inline: true })} to={clientPath(personId, tab)}>
        {copy.settleOn[tab]}
      </OpsLink>
    </>
  );
}

/** A row each's decision for those who may decide: Erase, or keep the account with a reason, each in the drawer. */
function RowDecision({ request, onOpen }: { request: DeletionRequest; onOpen: (id: string, start: Choice) => void }) {
  return (
    <td className={ACTIONS}>
      <RowActions>
        <Button
          words
          variant="secondary"
          tone="danger"
          size="small"
          inRow
          aria-label={copy.deleteLabel(request.name)}
          onClick={() => {
            onOpen(request.id, "delete");
          }}
        >
          {copy.delete}
        </Button>
        <RowButton
          words
          aria-label={copy.rejectLabel(request.name)}
          onClick={() => {
            onOpen(request.id, "reject");
          }}
        >
          {copy.reject}
        </RowButton>
      </RowActions>
    </td>
  );
}

interface RowsProps {
  readonly requests: readonly DeletionRequest[];
  readonly now: Date;
  readonly mayDecide: boolean;
  readonly onOpen: (id: string, start: Choice | null) => void;
}

/** The requests waiting, a row each: whose, when they asked, when it falls due, and what to settle first. */
function RequestRows({ requests, now, mayDecide, onOpen }: RowsProps) {
  return (
    <TableScroll labelledBy="deletions">
      <Table>
        <thead>
          <tr>
            {copy.columns.map((column, at) => (
              <th key={column} scope="col" className={columnWidth(WIDTHS[at])}>
                {column}
              </th>
            ))}
            {mayDecide && (
              <th scope="col" className={columnWidth("fit")}>
                <VisuallyHidden>{copy.actions}</VisuallyHidden>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {requests.map((request) => (
            <tr key={request.id} id={rowId(ROW, request.id)} tabIndex={-1}>
              <RowHead>
                <RowOpener
                  aria-label={copy.openLabel(request.name)}
                  onOpen={() => {
                    onOpen(request.id, null);
                  }}
                >
                  {request.name}
                </RowOpener>
              </RowHead>
              <td>{plainDay(indiaDate(request.requested_at))}</td>
              <td>
                <span className={styles.due}>{plainDay(indiaDate(request.due))}</span>
                <Left due={request.due} now={now} />
              </td>
              <td>{copy.settle[request.settle_first ?? "none"]}</td>
              {mayDecide && <RowDecision request={request} onOpen={onOpen} />}
            </tr>
          ))}
        </tbody>
      </Table>
    </TableScroll>
  );
}

export function DeletionsScreen() {
  const [loaded, retry] = useLoad(deletionRequestsApi.deletionRequests);
  const mayDecide = useAccess().mayCall("POST /api/deletion-requests/{id}/decision");
  const [decided, setDecided] = useState<readonly string[]>([]);
  const [open, setOpen] = useState<{ readonly id: string; readonly start: Choice | null } | null>(null);
  // Keyed by how many were said, so the same words said again show again.
  const [said, setSaid] = useState<{ readonly words: string; readonly count: number } | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const focusHeading = useHeadingAfter(heading);
  const requests = loaded.state === "loaded" ? loaded.value.requests.filter((each) => !decided.includes(each.id)) : [];
  useHeaderSub(requests.length === 0 ? undefined : copy.toDecide(requests.length));
  // A task links to its request's row ("#request-…"), which opens it once the list is read.
  const target = useTargetRow(loaded.state === "loaded");
  useEffect(() => {
    if (loaded.state === "loaded" && target?.startsWith(`${ROW}-`) === true) {
      setOpen({ id: target.slice(ROW.length + 1), start: null });
    }
  }, [loaded.state, target]);
  // Every row is drawn, however many: a task's link names one of them.
  const view = useTableView(requests, [{ label: copy.columns[1], day: (each) => indiaDate(each.requested_at) }], {
    page: Infinity,
  });
  if (loaded.state !== "loaded") {
    return (
      <Panel titleId="deletions" title={deletions.title} headingRef={heading}>
        <Narrowing view={view} label={copy.narrow} waiting />
        <PanelWaits loaded={loaded} onRetry={retry} />
      </Panel>
    );
  }

  const now = new Date(apiNow());
  const opened = requests.find((each) => each.id === open?.id) ?? null;
  return (
    // Titled as its page, so its heading is read, not shown again, and its count stands beside the page's title.
    <Panel titleId="deletions" title={deletions.title} count={requests.length} headingRef={heading}>
      {requests.length === 0 ? (
        <EmptyState look="panel" done line={copy.empty} />
      ) : (
        <>
          <Narrowing view={view} label={copy.narrow} />
          <RequestRows
            requests={view.shown}
            now={now}
            mayDecide={mayDecide}
            onOpen={(id, start) => {
              setOpen({ id, start });
            }}
          />
          <TableEnd view={view} />
        </>
      )}
      {said !== null && <Toast key={said.count}>{said.words}</Toast>}
      {opened !== null && (
        <Drawer
          title={opened.name}
          onClose={() => {
            setOpen(null);
          }}
        >
          <Request
            request={opened}
            now={now}
            mayDecide={mayDecide}
            start={open?.start ?? null}
            onDecided={(choice) => {
              if (choice === "delete") forgetClient(opened.person_id);
              setDecided((already) => [...already, opened.id]);
              setSaid((was) => ({ words: copy.done[choice], count: (was?.count ?? 0) + 1 }));
              focusHeading(opened.id);
              setOpen(null);
            }}
          />
        </Drawer>
      )}
    </Panel>
  );
}
