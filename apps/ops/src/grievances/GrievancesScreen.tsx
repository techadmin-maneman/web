// Requests › Concerns: what a client has said about how we use their data, raised in their app and answered here
// (docs/decisions/0049-dpdp.md). A row each, as the redesign draws them, opened in a drawer to answer. Recording the
// answer closes it and writes `grievance.resolve` to the audit log (ADR 0031); it messages nobody, since ops answer the
// client on the number shown.

import { errorText } from "@maneman/web-kit/refusal";
import { Button } from "@maneman/ui/Button";
import { Field, TextArea } from "@maneman/ui/Field";
import { Drawer } from "@maneman/ui/Drawer";
import { EmptyState } from "@maneman/ui/EmptyState";
import { InlineMessage } from "@maneman/ui/InlineMessage";
import { Panel } from "@maneman/ui/Panel";
import { RowHead } from "@maneman/ui/RowHead";
import { classes } from "@maneman/ui/classes";
import { CellDetail, columnWidth, givesWay, Table, TableScroll } from "@maneman/ui/Table";
import { Narrowing, TableEnd } from "@maneman/ui/TableTools";
import { useTableView } from "@maneman/ui/useTableView";
import { TextButton } from "@maneman/ui/TextLink";
import { Toast } from "@maneman/ui/Toast";
import { useLoad } from "@maneman/ui/useLoad";
import { useMissing } from "@maneman/ui/useMissing";
import { rowId, useTargetRow } from "@maneman/ui/target";
import { firstShown } from "@maneman/ui/words";
import { indiaDate } from "@maneman/web-kit/dates";
import { useEffect, useRef, useState } from "react";
import { type Grievance } from "../api.ts";
import { Reach } from "../clients/index.ts";
import { OpsLink } from "../frame/Shell.tsx";
import { useHeaderSub } from "../frame/PageHead.tsx";
import { grievances } from "../content/decisions.ts";
import { useAccess } from "../lib/access.ts";
import { Left } from "../lib/Left.tsx";
import { useHeadingAfter } from "../lib/heading-after.ts";
import { phoneWords } from "../lib/phone.ts";
import { clientPath } from "../route.ts";
import { PanelWaits } from "../lib/PanelWaits.tsx";
import { typeLook } from "@maneman/ui/type";
import styles from "./grievances.module.css";
import { Refusal } from "@maneman/ui/Refusal";
import { grievancesApi } from "./grievances-api.ts";
import { apiNow } from "@maneman/web-kit/clock";
import { plainDay } from "@maneman/web-kit/plain-date";

/** Where a grievance is in its answer: open, sending, or refused by the API. */
type Answering =
  { readonly step: "open" } | { readonly step: "sending" } | { readonly step: "failed"; readonly code: string };

const copy = grievances.queue;
/** A row's kind in its id, as a task's link names it: "grievance-…". */
const ROW = "grievance";

interface AnswerProps {
  readonly each: Grievance;
  readonly now: Date;
  /** Whether the person's access lets them record the answer. */
  readonly mayAnswer: boolean;
  readonly onAnswered: () => void;
}

/** One concern opened: who raised it and when, the client's own words, and the answer that closes it. */
function Answer({ each, now, mayAnswer, onAnswered }: AnswerProps) {
  const [answering, setAnswering] = useState<Answering>({ step: "open" });
  const [response, setResponse] = useState("");
  const missing = useMissing({ answer: response.trim() === "" ? "" : null });

  const send = async () => {
    setAnswering({ step: "sending" });
    const answer = await grievancesApi.resolveGrievance(each.id, response.trim());
    if (answer.ok) onAnswered();
    else setAnswering({ step: "failed", code: answer.code });
  };

  const sending = answering.step === "sending";
  return (
    <>
      <div className={styles.head}>
        <OpsLink className={typeLook("body", styles.name)} to={clientPath(each.person_id, "consents")}>
          {each.name}
        </OpsLink>
        <Left due={each.due} now={now} />
      </div>
      <p className={typeLook("body", styles.who)}>
        {copy.raised(phoneWords(each.mobile), plainDay(indiaDate(each.raised_at)))}
      </p>
      <Reach name={each.name} mobile={each.mobile} />
      {/* The client's own words, kept apart from ours so nobody answers a paraphrase. */}
      <blockquote className={styles.words}>{each.text}</blockquote>
      {mayAnswer && (
        <div className={styles.answer}>
          <Field label={copy.label} error={missing.at("answer")}>
            {(control) => (
              <TextArea
                {...control}
                className={styles.answerField}
                maxLength={2000}
                value={response}
                onChange={(event) => {
                  setResponse(event.target.value);
                }}
              />
            )}
          </Field>
          {answering.step === "failed" && (
            <Refusal className={styles.error} said={errorText(copy.errors, { code: answering.code })} />
          )}
          <div className={styles.actions}>
            <Button
              variant="primary"
              size="small"
              busy={sending}
              busyLabel={copy.sending}
              onClick={missing.press(send)}
            >
              {copy.send}
            </Button>
          </div>
        </div>
      )}
    </>
  );
}

/** As the table narrows, the day a concern was raised goes beneath its client. */
const RAISED = "second";

/** The concerns open, a row each: who raised it, what about, when, and how long is left to answer. */
function ConcernRows(props: { items: readonly Grievance[]; now: Date; onOpen: (id: string) => void }) {
  const [client, concern, raised, answerBy] = copy.columns;
  return (
    <TableScroll labelledBy="grievances">
      <Table>
        <thead>
          <tr>
            <th scope="col">{client}</th>
            <th scope="col">{concern}</th>
            <th scope="col" className={classes(columnWidth("amount"), givesWay(RAISED))}>
              {raised}
            </th>
            <th scope="col" className={columnWidth("amount")}>
              {answerBy}
            </th>
          </tr>
        </thead>
        <tbody>
          {props.items.map((each) => (
            <tr key={each.id} id={rowId(ROW, each.id)} tabIndex={-1}>
              <RowHead>
                <TextButton
                  compact
                  aria-label={copy.openLabel(each.name)}
                  onClick={() => {
                    props.onOpen(each.id);
                  }}
                >
                  {each.name}
                </TextButton>
                <CellDetail once={RAISED} name={raised}>
                  {plainDay(indiaDate(each.raised_at))}
                </CellDetail>
              </RowHead>
              <td className={styles.concern} title={each.text}>
                {each.text}
              </td>
              <td className={givesWay(RAISED)}>{plainDay(indiaDate(each.raised_at))}</td>
              <td>
                <span className={styles.due}>{plainDay(indiaDate(each.due))}</span>
                <Left due={each.due} now={props.now} />
              </td>
            </tr>
          ))}
        </tbody>
      </Table>
    </TableScroll>
  );
}

export function GrievancesScreen() {
  const [loaded, retry] = useLoad(grievancesApi.grievances);
  const mayAnswer = useAccess().mayCall("POST /api/grievances/{id}/resolve");
  const [answered, setAnswered] = useState<readonly string[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  // Keyed by how many were said, so the same words said again show again.
  const [said, setSaid] = useState<{ readonly words: string; readonly count: number } | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const focusHeading = useHeadingAfter(heading);
  const items = loaded.state === "loaded" ? loaded.value.grievances.filter((each) => !answered.includes(each.id)) : [];
  useHeaderSub(items.length === 0 ? undefined : copy.openCount(items.length));
  // A task links to its concern's row ("#grievance-…"), which opens it once the list is read.
  const target = useTargetRow(loaded.state === "loaded");
  useEffect(() => {
    if (loaded.state === "loaded" && target?.startsWith(`${ROW}-`) === true) setOpen(target.slice(ROW.length + 1));
  }, [loaded.state, target]);
  // Every row is drawn, however many: a task's link names one of them.
  const view = useTableView(items, [{ label: copy.columns[2], day: (each) => indiaDate(each.raised_at) }], {
    page: Infinity,
  });
  if (loaded.state !== "loaded") {
    return (
      <Panel titleId="grievances" title={grievances.title} headingRef={heading}>
        <Narrowing view={view} label={copy.narrow} waiting />
        <PanelWaits loaded={loaded} onRetry={retry} />
      </Panel>
    );
  }

  const now = new Date(apiNow());
  const opened = items.find((each) => each.id === open) ?? null;
  const close = () => {
    setOpen(null);
  };
  return (
    // Titled as its page, so its heading is read, not shown again, and its count stands beside the page's title.
    <Panel titleId="grievances" title={grievances.title} count={items.length} headingRef={heading}>
      {items.length === 0 ? (
        <EmptyState look="panel" done line={copy.empty} />
      ) : (
        <>
          <Narrowing view={view} label={copy.narrow} />
          <ConcernRows items={view.shown} now={now} onOpen={setOpen} />
          <TableEnd view={view} />
        </>
      )}
      {loaded.value.more && (
        <InlineMessage tone="note" className={styles.first}>
          {firstShown(loaded.value.grievances.length)}
        </InlineMessage>
      )}
      {said !== null && <Toast key={said.count}>{said.words}</Toast>}
      {opened !== null && (
        <Drawer title={opened.name} onClose={close}>
          <Answer
            each={opened}
            now={now}
            mayAnswer={mayAnswer}
            onAnswered={() => {
              setAnswered((already) => [...already, opened.id]);
              setSaid((was) => ({ words: copy.closed(opened.name), count: (was?.count ?? 0) + 1 }));
              focusHeading(opened.id);
              close();
            }}
          />
        </Drawer>
      )}
    </Panel>
  );
}
