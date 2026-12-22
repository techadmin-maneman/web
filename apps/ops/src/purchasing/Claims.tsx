// Operations · Purchasing, its claims (docs/decisions/0169-supplier-claims.md): every open claim on a supplier and the
// latest settled, each opened in a drawer for its next step; then the returned pieces handed in to settle.

import { Toast } from "@maneman/ui/Toast";
import { Panel } from "@maneman/ui/Panel";
import { TextButton, TextLink } from "@maneman/ui/TextLink";
import { EmptyState } from "@maneman/ui/EmptyState";
import { ViewRows } from "@maneman/ui/ListRow";
import { Note } from "@maneman/ui/Note";
import { CellDetail, FIGURE, givesWay, Table, TableScroll } from "@maneman/ui/Table";
import { ListTotal, Narrowing, SortHeads, TableEnd, TableTotal } from "@maneman/ui/TableTools";
import { useTableView, type Column } from "@maneman/ui/useTableView";
import { useLoad, type Loaded } from "@maneman/ui/useLoad";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { ReadRow } from "@maneman/ui/RecordRows";
import { errorText, type Failure } from "@maneman/web-kit/refusal";
import { indiaDate } from "@maneman/web-kit/dates";
import { dotted, keptWhole } from "@maneman/web-kit/kept-whole";
import { inCurrency, inCurrencyWhole } from "@maneman/web-kit/money";
import { plainDate } from "@maneman/web-kit/plain-date";
import { firstShown } from "@maneman/ui/words";
import { useCallback, useEffect, useRef, useState } from "react";
import { rowId, useTargetRow } from "@maneman/ui/target";
import { purchasing as copy } from "../content/purchasing.ts";
import form from "@maneman/ui/forms.module.css";
import { PanelLoading, PanelFailed, PanelMissing } from "@maneman/ui/States";
import { useAccess } from "../lib/access.ts";
import { goOnFrom } from "../lib/go-on-from.ts";
import { useIsPhone } from "../lib/media.ts";
import { useSaid } from "../lib/said.ts";
import { ClaimSteps, type ClaimAnswer } from "./ClaimSteps.tsx";
import { ReturnedPieces } from "./ReturnedPieces.tsx";
import type { Claim, SupplierClaims, Orders } from "./types.ts";
import { Refusal } from "@maneman/ui/Refusal";
import styles from "./purchasing.module.css";
import { classes } from "@maneman/ui/classes";
import { RowHead } from "@maneman/ui/RowHead";
import { isOpenClaim } from "./open-orders.ts";
import { showPath } from "./order-show.ts";
import { purchasingApi } from "./purchasing-api.ts";
import { inEachCurrency, leavesSomeOut, standingOnes } from "./totals.ts";
import { WholeWords } from "@maneman/ui/WholeWords";
import { BooksSaid, BooksState, booksWords } from "../lib/BooksBadge.tsx";

/** What a hair patch's pieces failed, where the claim names it: "Colour against the ring, Density". */
const failedOn = (claim: Claim): string => (claim.failed_points ?? []).map(keptWhole).join(", ");

/** As the table narrows, the day a claim was drafted stands beneath its number. */
const DRAFTED = "early";

/** Then why it was made, beneath what it is for. */
const REASON = "second";

/** And on the narrowest table, the supplier beneath the claim. */
const SUPPLIER = "third";

/** How a link to one claim names it: "/purchasing#claim-…". */
const CLAIM_ROW = rowId("claim", "");

/** What a claim is worth: the credit given, else what was claimed at the order's price. */
export const worthOf = (claim: Claim): number => claim.credit_amount ?? claim.unit_price * claim.quantity;

export const isOn = (claim: Claim): boolean => claim.state !== "rejected" && claim.state !== "withdrawn";

/** Where a claim stands in words: its outcome once settled, else its state. */
export const standingOf = (claim: Claim) =>
  claim.outcome === null ? copy.claims.states[claim.state] : copy.claims.outcomes[claim.outcome];

/** Where Books stands with a claim's vendor credit, in the words its badge reads. */
export const booksOf = (claim: Claim) => booksWords(claim.books);

function columnsFor(supplierOf: (id: string) => string): readonly Column<Claim>[] {
  const [number, supplier, item, reason, status, books, drafted, value] = copy.claims.columns;
  return [
    { label: number, sort: (claim) => claim.number, width: "short" },
    {
      label: supplier,
      sort: (claim) => supplierOf(claim.supplier_id),
      choice: (claim) => supplierOf(claim.supplier_id),
      width: "amount",
      givesWay: SUPPLIER,
    },
    { label: item, sort: (claim) => claim.name },
    {
      label: reason,
      sort: (claim) => copy.claims.reasons[claim.reason],
      choice: (claim) => copy.claims.reasons[claim.reason],
      givesWay: REASON,
    },
    { label: status, sort: standingOf, choice: standingOf, width: "short" },
    { label: books, sort: booksOf, choice: booksOf },
    {
      label: drafted,
      sort: (claim) => claim.drafted_at,
      day: (claim) => indiaDate(claim.drafted_at),
      width: "short",
      givesWay: DRAFTED,
    },
    {
      label: value,
      sort: worthOf,
      total: (rows) =>
        inEachCurrency(standingOnes(rows, isOn).map((claim) => ({ amount: worthOf(claim), currency: claim.currency }))),
      figure: true,
      width: "amount",
    },
  ];
}

/** What a claim is for, a hair patch's code beneath it: the same in the table and the claim's drawer. */
function ItemClaimed({ claim }: { claim: Claim }) {
  return (
    <>
      {copy.claims.item(claim.name, claim.quantity, claim.piece_code)}
      {claim.piece_code !== null && (
        <CellDetail>
          <WholeWords text={claim.piece_code} />
        </CellDetail>
      )}
    </>
  );
}

/** Why it is claimed, the checks its pieces failed beneath. */
function ReasonClaimed({ claim }: { claim: Claim }) {
  return (
    <>
      {copy.claims.reasons[claim.reason]}
      {failedOn(claim) !== "" && <CellDetail>{failedOn(claim)}</CellDetail>}
    </>
  );
}

function ClaimRow(props: { claim: Claim; supplier: string; onOpen: (id: string) => void }) {
  const { claim } = props;
  return (
    <tr>
      <RowHead>
        {/* A link to the claim comes to this button, so the keyboard is back on it as the drawer closes. */}
        <TextButton
          compact
          id={rowId("claim", claim.id)}
          aria-label={copy.claims.open(copy.claims.number(claim.number))}
          onClick={() => {
            props.onOpen(claim.id);
          }}
        >
          {copy.claims.number(claim.number)}
        </TextButton>
        <CellDetail once={SUPPLIER}>
          <span className={styles.beneathClaim}>{props.supplier}</span>
        </CellDetail>
        <CellDetail once={DRAFTED}>{plainDate(indiaDate(claim.drafted_at))}</CellDetail>
      </RowHead>
      <td className={classes(styles.supplier, givesWay(SUPPLIER))}>{props.supplier}</td>
      <td>
        <ItemClaimed claim={claim} />
        <CellDetail once={REASON}>
          <ReasonClaimed claim={claim} />
        </CellDetail>
      </td>
      <td className={givesWay(REASON)}>
        <ReasonClaimed claim={claim} />
      </td>
      <td>{standingOf(claim)}</td>
      <td>
        <BooksState books={claim.books} />
      </td>
      <td className={givesWay(DRAFTED)}>{plainDate(indiaDate(claim.drafted_at))}</td>
      <td className={FIGURE}>{inCurrency(worthOf(claim), claim.currency)}</td>
    </tr>
  );
}

/** A phone's line for a claim: who it is on, what for and why, where Books stands with its credit, and its worth. */
const metaOf = (claim: Claim, supplier: string): string =>
  dotted(
    supplier,
    copy.claims.item(claim.name, claim.quantity, claim.piece_code),
    copy.claims.reasons[claim.reason],
    claim.books === "none" ? null : booksOf(claim),
    inCurrencyWhole(worthOf(claim), claim.currency),
  );

function ClaimsTable({
  claims,
  supplierOf,
  onOpen,
}: {
  claims: SupplierClaims;
  supplierOf: (id: string) => string;
  onOpen: (id: string) => void;
}) {
  const view = useTableView(claims.claims, columnsFor(supplierOf), {
    search: (claim) => `${copy.claims.number(claim.number)} ${claim.name} ${claim.piece_code ?? ""}`,
  });
  const phone = useIsPhone();
  if (claims.claims.length === 0) return <EmptyState look="panel" line={copy.claims.none} />;
  const totalLabel = leavesSomeOut(view.matched, isOn) ? copy.claims.totalOn : undefined;
  const top = (
    <>
      {claims.more && <Note>{firstShown(claims.claims.length)}</Note>}
      <Narrowing view={view} label={copy.claims.find} />
    </>
  );
  if (phone) {
    return (
      <>
        {top}
        <ViewRows
          rows={view.shown}
          label={copy.claims.title}
          row={(claim) => ({
            key: claim.id,
            // As the table's button: a link to the claim, and its drawer closing, put the keyboard here.
            id: rowId("claim", claim.id),
            title: copy.claims.number(claim.number),
            meta: metaOf(claim, supplierOf(claim.supplier_id)),
            end: standingOf(claim),
            endTone: isOpenClaim(claim) ? "attention" : "muted",
            label: copy.claims.open(copy.claims.number(claim.number)),
            onClick: () => {
              onOpen(claim.id);
            },
          })}
        />
        {/* Of the whole list only: a total of one cut short would leave the rest out. */}
        {!claims.more && <ListTotal view={view} label={totalLabel} />}
        <TableEnd view={view} />
      </>
    );
  }
  return (
    <>
      {top}
      <TableScroll labelledBy="claims">
        <Table className={styles.claims}>
          <thead>
            <tr>
              <SortHeads view={view} />
            </tr>
          </thead>
          <tbody>
            {view.shown.map((claim) => (
              <ClaimRow key={claim.id} claim={claim} supplier={supplierOf(claim.supplier_id)} onOpen={onOpen} />
            ))}
          </tbody>
          {!claims.more && <TableTotal view={view} label={totalLabel} />}
        </Table>
      </TableScroll>
      <TableEnd view={view} />
    </>
  );
}

interface InDrawer {
  readonly supplierOf: (id: string) => string;
  readonly onClose: () => void;
  readonly onDone: (answer: ClaimAnswer, words: string) => void;
}

/**
 * A claim a link names that the list leaves out, read by itself: its drawer opens at once, to say so, and the claim
 * comes into the same one, or a line that there is none to open.
 */
function OlderClaim({ id, supplierOf, onClose, onDone }: InDrawer & { readonly id: string }) {
  const [loaded, retry] = useLoad(useCallback(() => purchasingApi.claims({ id }), [id]));
  const claim = loaded.state === "loaded" ? loaded.value.claims[0] : undefined;
  const head = claim === undefined ? { title: copy.claims.columns[0] } : headOf(claim, supplierOf);
  return (
    <FormDrawer {...head} onClose={onClose}>
      {loaded.state === "loading" && <PanelLoading />}
      {loaded.state === "failed" && <PanelFailed onRetry={retry} requestId={loaded.requestId} />}
      {loaded.state === "loaded" && claim === undefined && <PanelMissing line={copy.claims.missing} />}
      {claim !== undefined && <ClaimRead claim={claim} onDone={onDone} onClose={onClose} />}
    </FormDrawer>
  );
}

/** The claims as the page read them, once for the figures over the lists and for these. */
export function Claims(props: {
  readonly orders: Orders;
  readonly loaded: Loaded<SupplierClaims>;
  readonly onRetry: () => void;
  readonly onChanged: (claims: SupplierClaims) => void;
}) {
  const { orders, loaded } = props;
  const [open, setOpen] = useState<string | null>(null);
  const [said, say] = useSaid();
  const [failure, setFailure] = useState<Failure | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const current = loaded.state === "loaded" ? loaded.value : null;
  const supplierOf = (id: string) => orders.suppliers.find((each) => each.id === id)?.name ?? id;
  const answered = (answer: ClaimAnswer, words: string) => {
    if (answer.ok) {
      props.onChanged(answer.body);
      say(words);
      setFailure(null);
    } else setFailure({ code: answer.code, fields: answer.fields });
  };
  const returnsHeading = useRef<HTMLHeadingElement>(null);
  // A piece settled leaves its list, and the list goes with its last: the keyboard goes on to the title still there.
  const settled = (answer: ClaimAnswer, words: string) => {
    answered(answer, words);
    if (answer.ok) goOnFrom(() => returnsHeading.current ?? heading.current ?? document.getElementById("content"));
  };
  const opened = current?.claims.find((each) => each.id === open) ?? null;
  // A link to one claim (from its supplier's page: rowPath("/purchasing", "claim", id)) opens it once loaded.
  const loadedClaims = current !== null;
  const target = useTargetRow(loadedClaims);
  useEffect(() => {
    if (!loadedClaims || !target?.startsWith(CLAIM_ROW)) return;
    setOpen(target.slice(CLAIM_ROW.length));
    // Followed once: the page read again, as when the claim has moved on, says so rather than opening it over the words.
    window.history.replaceState(window.history.state, "", showPath("claims"));
  }, [loadedClaims, target, setOpen]);
  if (loaded.state === "loading") return <PanelLoading />;
  if (loaded.state === "failed") return <PanelFailed onRetry={props.onRetry} requestId={loaded.requestId} />;
  if (current === null) return null;
  // Back to the claim's row as its drawer closes; to the list's title for one the list leaves out.
  const close = () => {
    setOpen(null);
    goOnFrom(() => heading.current ?? document.getElementById("content"));
  };
  const inDrawer: InDrawer = {
    supplierOf,
    onClose: close,
    onDone: (answer, words) => {
      close();
      answered(answer, words);
    },
  };
  // Each is drawn only while it holds something; with neither, the claims say there are none.
  return (
    <>
      {said !== null && <Toast key={said.nth}>{said.words}</Toast>}
      {current.claims.length === 0 && current.returns.length === 0 && (
        <Panel titleId="claims" title={copy.claims.title}>
          <EmptyState look="panel" line={copy.claims.none} />
        </Panel>
      )}
      {current.claims.length > 0 && (
        <Panel titleId="claims" title={copy.claims.title} headingRef={heading}>
          <ClaimsTable claims={current} supplierOf={supplierOf} onOpen={setOpen} />
        </Panel>
      )}
      {opened !== null && <ClaimDrawer key={opened.id} claim={opened} {...inDrawer} />}
      {opened === null && open !== null && <OlderClaim key={open} id={open} {...inDrawer} />}
      {failure !== null && <Refusal className={form.error} said={errorText(copy.errors, failure)} />}
      {current.returns.length > 0 && (
        <Panel titleId="returned-pieces" title={copy.returns.title} headingRef={returnsHeading}>
          <ReturnedPieces pieces={current.returns} onAnswer={settled} />
        </Panel>
      )}
    </>
  );
}

/** A claim's drawer names the claim, and beneath it the order it is from and its supplier. */
const headOf = (claim: Claim, supplierOf: (id: string) => string) => ({
  title: copy.claims.number(claim.number),
  sub: `${copy.claims.from(copy.number(claim.order_number))} · ${supplierOf(claim.supplier_id)}`,
});

/** One claim in a drawer beside the list, opened by its row or a link to it; a refusal is said in the drawer. */
function ClaimDrawer({ claim, supplierOf, onClose, onDone }: InDrawer & { readonly claim: Claim }) {
  return (
    <FormDrawer {...headOf(claim, supplierOf)} onClose={onClose}>
      <ClaimRead claim={claim} onDone={onDone} onClose={onClose} />
    </FormDrawer>
  );
}

/** What the claim says, and its next step. */
function ClaimRead(props: Omit<InDrawer, "supplierOf"> & { readonly claim: Claim }) {
  const { claim } = props;
  const mayOpenPhoto = useAccess().mayCall("GET /api/stock-photos/{id}");
  const [, , item, reason, status, books, , value] = copy.claims.columns;
  const notes = [
    [copy.claims.noted, claim.note],
    [copy.claims.sentWith, claim.note_sent],
    [copy.claims.settledWith, claim.note_settled],
    [copy.claims.withdrawnFor, claim.note_withdrawn],
  ] as const;
  return (
    <>
      <div className={form.record}>
        <ReadRow label={item} value={<ItemClaimed claim={claim} />} />
        <ReadRow label={reason} value={<ReasonClaimed claim={claim} />} />
        <ReadRow label={status} value={standingOf(claim)} />
        {claim.books !== "none" && (
          <ReadRow label={books} value={<BooksSaid books={claim.books} refused={claim.books_refused} />} />
        )}
        <ReadRow label={value} value={inCurrency(worthOf(claim), claim.currency)} />
        {notes.map(([label, note]) => note !== null && <ReadRow key={label} label={label} value={note} />)}
        {claim.photo_id !== null && mayOpenPhoto && (
          <ReadRow
            label={copy.photo.photo}
            value={
              <TextLink href={`/api/stock-photos/${claim.photo_id}`} newTab>
                {copy.photo.view}
              </TextLink>
            }
          />
        )}
      </div>
      <ClaimSteps claim={claim} onDone={props.onDone} onClose={props.onClose} />
    </>
  );
}
