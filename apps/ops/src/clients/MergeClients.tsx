// Two records of one client merged, in the drawer of ./EditClient.tsx: the other record found by name or number, then
// the two beside each other, which one is kept, and the client as they will be, before it is done for good
// (docs/decisions/0397-merging-two-clients.md).

import { Badge } from "@maneman/ui/Badge";
import { Button } from "@maneman/ui/Button";
import { BackButton } from "@maneman/ui/CancelButton";
import { ChoiceCard } from "@maneman/ui/ChoiceCard";
import { DescriptionList } from "@maneman/ui/DescriptionList";
import { Checkbox, Fieldset } from "@maneman/ui/Field";
import { Initials } from "@maneman/ui/Initials";
import { ListRow, ListRows } from "@maneman/ui/ListRow";
import { Note } from "@maneman/ui/Note";
import { NoValue } from "@maneman/ui/NoValue";
import { Notice } from "@maneman/ui/Notice";
import { Refusal, Refused } from "@maneman/ui/Refusal";
import { RowGroupTitle } from "@maneman/ui/RowGroupTitle";
import { SearchInput } from "@maneman/ui/SearchInput";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { whenLoaded, type Loaded } from "@maneman/ui/useLoad";
import { useMissing } from "@maneman/ui/useMissing";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { LIST_TOOLS } from "@maneman/ui/words";
import { addressLine } from "@maneman/web-kit/address";
import { fullDate, indiaDate } from "@maneman/web-kit/dates";
import { quantity } from "@maneman/web-kit/figures";
import { areaWhole, dotted } from "@maneman/web-kit/kept-whole";
import { rupees } from "@maneman/web-kit/money";
import type { Failure } from "@maneman/web-kit/refusal";
import { hasNumber } from "@rules/lib/has-number.ts";
import { hasName } from "@rules/lib/person-name.ts";
import { useEffect, useRef, useState } from "react";
import type { ClientsFound } from "../api.ts";
import { clients } from "../content.ts";
import { clientEdit } from "../content/client-edit.ts";
import { calledOf, markOf } from "../lib/called.ts";
import { searchable, type useClientsFound } from "../lib/clients-found.ts";
import { phoneWords } from "../lib/phone.ts";
import { STAGE_TONES } from "../lib/client-states.ts";
import { clientsApi, type RecordToMerge } from "./clients-api.ts";
import { typeLook } from "@maneman/ui/type";
import styles from "./edit-client.module.css";

const copy = clientEdit.merge;

type Found = ClientsFound["clients"][number];

/** Beneath a record found: the number that tells them apart, then their address shared, or their city. */
function metaOf(client: Found): string {
  const number = hasName(client.name) ? phoneWords(client.second_number ?? client.mobile) : null;
  return dotted(number, client.same_address ? copy.sameAddress : client.city);
}

/** What the search came to where it lists nobody; null while too little is typed to ask, and where it failed. */
function saidOf(text: string, { state, clients: found }: ReturnType<typeof useClientsFound>): string | null {
  if (!searchable(text) || found.length > 0 || state === "failed") return null;
  return state === "finding" ? copy.finding : clients.find.none(text.trim());
}

/** The client's other record, found as a name or a number is typed. */
export function FindOther(props: {
  text: string;
  onText: (text: string) => void;
  found: ReturnType<typeof useClientsFound>;
  onPick: (other: string) => void;
}) {
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => {
    box.current?.focus();
  }, []);
  const said = saidOf(props.text, props.found);
  const { clients: theirs, state, more, retry, requestId } = props.found;
  return (
    <>
      <SearchInput ref={box} label={copy.find} value={props.text} onChange={props.onText} />
      {theirs.length > 0 && (
        <ListRows label={copy.found} inPanel className={styles.found}>
          {theirs.map((client) => {
            const called = calledOf(client.name, client.mobile);
            return (
              <ListRow
                key={client.id}
                mark={<Initials name={markOf(called)} small />}
                title={called}
                meta={metaOf(client)}
                end={
                  client.not_a_client ? (
                    <Badge>{clients.notAClient}</Badge>
                  ) : (
                    <Badge tone={STAGE_TONES[client.stage]}>{clients.stages[client.stage]}</Badge>
                  )
                }
                chevron
                wrap
                onClick={() => {
                  props.onPick(client.id);
                }}
              />
            );
          })}
        </ListRows>
      )}
      <div className={styles.said} role="status">
        {said !== null && <Note>{said}</Note>}
        {theirs.length > 0 && state === "settled" && (
          <VisuallyHidden>{LIST_TOOLS.matching(theirs.length)}</VisuallyHidden>
        )}
        {more && <Note>{clients.find.more}</Note>}
      </div>
      {state === "failed" && <PanelFailed onRetry={retry} requestId={requestId} />}
    </>
  );
}

/** The record kept, and the one merged into it. */
export interface Merged {
  readonly kept: string;
  readonly gone: string;
}

type Records = readonly RecordToMerge[];

/** The merge being made: the other record picked, the two as read, which is kept, the tick, and the send. */
export function useMerge(clientId: string, onMerged: (merged: Merged) => void) {
  const [other, setOther] = useState<string | null>(null);
  const [records, setRecords] = useState<Loaded<Records>>({ state: "loading" });
  const [kept, setKept] = useState(clientId);
  const [spoke, setSpoke] = useState(false);
  const [failed, setFailed] = useState<Failure | null>(null);
  const [busy, once] = useOneAtATime();
  // The last read asked, so an answer for a record picked before it is let go.
  const asked = useRef(0);

  /** The record picked, read beside the client's own, which is the one kept until told otherwise. */
  const pick = async (id: string) => {
    asked.current += 1;
    const mine = asked.current;
    setOther(id);
    setKept(clientId);
    setSpoke(false);
    setFailed(null);
    setRecords({ state: "loading" });
    const answer = await clientsApi.recordsToMerge(clientId, id);
    if (mine !== asked.current) return;
    setRecords(
      answer.ok
        ? { state: "loaded", value: answer.body.records }
        : { state: "failed", notFound: answer.status === 404, requestId: answer.requestId },
    );
  };
  const send = () =>
    once(async () => {
      if (other === null) return;
      setFailed(null);
      const gone = kept === clientId ? other : clientId;
      const answer = await clientsApi.merge(kept, gone);
      if (answer.ok) onMerged({ kept, gone });
      else setFailed(answer);
    });
  const retry = () => {
    if (other !== null) void pick(other);
  };
  return { records, kept, keep: setKept, spoke, setSpoke, failed, busy, pick, retry, send };
}

type Merge = ReturnType<typeof useMerge>;

/**
 * Merge, once staff say they spoke to the client, and the way back to the search; above them, where the foot keeps it in
 * view, that it is for good, the tick, and why it was refused.
 */
export function MergeFoot({ merge, onBack }: { merge: Merge; onBack: () => void }) {
  const missing = useMissing({ spoke: merge.spoke ? null : "" });
  return (
    <>
      {merge.records.state === "loaded" && (
        <div className={styles.before}>
          <Notice tone="warning">{copy.forGood}</Notice>
          <Checkbox
            className={styles.spoke}
            label={copy.spoke(merge.records.value.every((record) => hasNumber(record.mobile)))}
            checked={merge.spoke}
            disabled={merge.busy}
            aria-invalid={missing.at("spoke") === null ? undefined : true}
            onChange={(event) => {
              merge.setSpoke(event.target.checked);
            }}
          />
          <Refused failed={merge.failed} errors={copy.errors} boxes={[]} />
        </div>
      )}
      <BackButton disabled={merge.busy} onClick={onBack} />
      <Button
        variant="primary"
        busy={merge.busy}
        busyLabel={copy.sending}
        // Until both records are read.
        disabled={merge.records.state !== "loaded"}
        onClick={missing.press(merge.send)}
      >
        {copy.send}
      </Button>
    </>
  );
}

/** "Client since 3 Dec 2026", "Lead since 28 Nov 2026"; null for someone who is neither. */
function sinceOf(record: RecordToMerge): string | null {
  if (record.client_since !== null) return clients.head.since(fullDate(indiaDate(record.client_since)));
  return record.lead_since === null ? null : clients.head.leadSince(fullDate(indiaDate(record.lead_since)));
}

function RecordWords({ record }: { record: RecordToMerge }) {
  const since = sinceOf(record);
  return (
    <span className={styles.record}>
      <span>{calledOf(record.name, record.mobile)}</span>
      {hasName(record.name) && <span>{phoneWords(record.mobile)}</span>}
      {since !== null && <span className={typeLook("secondary")}>{since}</span>}
      <span className={typeLook("secondary")}>
        {copy.holds(record.visits, record.messages, record.paid === 0 ? null : rupees(record.paid))}
      </span>
    </span>
  );
}

/** The client once merged, the record chosen kept. */
function After({ records, kept }: { records: Records; kept: string }) {
  const after = (records.find((record) => record.id === kept) ?? records[0])?.after;
  if (after === undefined) return null;
  const chats = records.filter((record) => record.messages > 0).length;
  const numbers = after.second_numbers.map((number) => <span key={number}>{phoneWords(number)}</span>);
  return (
    <div className={styles.after}>
      <RowGroupTitle>{copy.after}</RowGroupTitle>
      <DescriptionList
        layout="ends"
        items={[
          { term: copy.rows.name, details: hasName(after.name) ? after.name : <NoValue /> },
          { term: copy.rows.signsIn, details: phoneWords(after.mobile) },
          ...(numbers.length === 0
            ? []
            : [{ term: copy.rows.second, details: <span className={styles.numbers}>{numbers}</span> }]),
          ...(after.address === null
            ? []
            : [
                {
                  term: copy.rows.address,
                  details: <span className={styles.address}>{areaWhole(addressLine(after.address))}</span>,
                },
              ]),
          { term: copy.rows.visits, details: quantity(after.visits) },
          { term: copy.rows.paid, details: rupees(after.paid) },
          { term: copy.rows.messages, details: copy.chats[chats] ?? copy.chats[0] },
          { term: copy.rows.invoices, details: copy.unchanged },
        ]}
      />
    </div>
  );
}

/** The two records, one to keep, and the client as they will be. */
export function TwoRecords({ merge }: { merge: Merge }) {
  return whenLoaded(merge.records, {
    loading: <PanelLoading shape="card" />,
    failed:
      merge.records.state === "failed" && merge.records.notFound ? (
        <Refusal said={copy.errors.not_found} />
      ) : (
        <PanelFailed
          onRetry={merge.retry}
          requestId={merge.records.state === "failed" ? merge.records.requestId : null}
        />
      ),
    loaded: (records) => (
      <>
        <Fieldset legend={copy.keep}>
          <div className={styles.records}>
            {records.map((record) => (
              <ChoiceCard
                key={record.id}
                name="keep"
                look="round"
                checked={merge.kept === record.id}
                disabled={merge.busy}
                onChange={() => {
                  merge.keep(record.id);
                }}
              >
                <RecordWords record={record} />
              </ChoiceCard>
            ))}
          </div>
        </Fieldset>
        <After records={records} kept={merge.kept} />
      </>
    ),
  });
}
