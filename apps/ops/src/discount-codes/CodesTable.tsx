// The codes as a table (./DiscountCodes.tsx): each code's terms, where it stands and what it has come to, narrowed by
// what it applies to, with a total; several chosen are deleted together, or switched off where a booking has taken
// them (docs/decisions/0392-rows-deleted-together-totals-and-periods.md).

import { VERBS } from "@maneman/brand/action-icons";
import { Badge } from "@maneman/ui/Badge";
import {
  ChosenActions,
  ChooseHead,
  ChooseRow,
  deletingChosen,
  useChoosing,
  type ChosenAction,
  type Choosing,
} from "@maneman/ui/ChosenActions";
import { classes } from "@maneman/ui/classes";
import { EmptyState } from "@maneman/ui/EmptyState";
import { NoValue } from "@maneman/ui/NoValue";
import { Note } from "@maneman/ui/Note";
import { CellDetail, givesWay, Table, TableScroll } from "@maneman/ui/Table";
import { Narrowing, SortHeads, TableEnd, TableTotal } from "@maneman/ui/TableTools";
import { TextButton } from "@maneman/ui/TextLink";
import { useTableView, type Column } from "@maneman/ui/useTableView";
import { indiaDate } from "@maneman/web-kit/dates";
import { quantity, sumOf } from "@maneman/web-kit/figures";
import { keptWhole } from "@maneman/web-kit/kept-whole";
import { roundRupees, rupees } from "@maneman/web-kit/money";
import { errorText } from "@maneman/web-kit/refusal";
import { plainDay, plainDate } from "@maneman/web-kit/plain-date";
import type { ReactNode } from "react";
import type { DiscountCode } from "../api.ts";
import { settings } from "../content/settings.ts";
import { useAccess } from "../lib/access.ts";
import { useIsPhone } from "../lib/media.ts";
import { WaitingFilters } from "../lib/PanelWaits.tsx";
import { yearBeneath } from "../lib/written.ts";
import { discountCodesApi } from "./discount-codes-api.ts";
import styles from "./discount-codes.module.css";
import { STATE_TONES } from "../lib/state-tones.ts";

const copy = settings.discountCodes;
const columns = copy.columns;

export const discountOf = (code: DiscountCode): string =>
  code.kind === "amount"
    ? rupees(code.value)
    : copy.percentOff(code.value, code.cap === null ? null : rupees(code.cap));
export const coversOf = (code: DiscountCode): string => code.covers.map((kind) => copy.coverShort[kind]).join(", ");
export const dayOf = (instant: string | null): ReactNode =>
  instant === null ? <NoValue /> : yearBeneath(plainDay(indiaDate(instant)));
export const usesOf = (code: DiscountCode): string =>
  code.max_uses === null ? quantity(code.uses) : copy.usesOf(code.uses, code.max_uses);

export const endsOf = (code: DiscountCode, today: string): string =>
  code.expires_on === null ? copy.noEnd : (code.expires_on < today ? copy.ended : copy.ends)(plainDay(code.expires_on));

/** Where a code stands: live, past its end, or switched off; its chip, and a pill in its row. */
export const stateOf = (code: DiscountCode, today: string): "live" | "ended" | "off" => {
  if (code.switched_off !== null) return "off";
  return code.expires_on !== null && code.expires_on < today ? "ended" : "live";
};

const TONES = { live: STATE_TONES.offer.on, ended: STATE_TONES.offer.off, off: STATE_TONES.offer.off };

/** A code by its name, the way its record opens. */
function CodeHead({ code, onOpen }: { code: DiscountCode; onOpen: (id: string) => void }) {
  return (
    <th scope="row" className={styles.code}>
      <TextButton
        compact
        aria-label={copy.open(code.code)}
        onClick={() => {
          onOpen(code.id);
        }}
      >
        {code.code}
      </TextButton>
      <CellDetail once={COVERS}>{coversOf(code)}</CellDetail>
    </th>
  );
}

/** Where a code stands, and as the table narrows the day it ends beneath: of one switched off, since when it has been. */
function StateCell({ code, today }: { code: DiscountCode; today: string }) {
  const off = code.switched_off === null ? null : plainDay(indiaDate(code.switched_off.at));
  const ends = code.expires_on === null ? copy.noEnd : copy.ends(plainDay(code.expires_on));
  return (
    <td>
      <Badge tone={TONES[stateOf(code, today)]}>
        <span>
          {copy.states[stateOf(code, today)]}
          {off !== null && <span className={givesWay(ENDS)}>{copy.since(off)}</span>}
        </span>
      </Badge>
      <CellDetail once={ENDS}>
        <span className={styles.day}>{off === null ? ends : copy.sinceDay(off)}</span>
      </CellDetail>
    </td>
  );
}

/** What a code's uses come to, to the rupee. */
const sumOrNone = (paise: number) => (paise === 0 ? <NoValue /> : keptWhole(roundRupees(paise)));

/** A code: its terms, where it stands, and its figures. */
function CodeRow(props: {
  code: DiscountCode;
  today: string;
  choosing: Choosing<DiscountCode>;
  onOpen: (id: string) => void;
}) {
  const { code, today } = props;
  return (
    <tr>
      <ChooseRow choosing={props.choosing} row={code} name={code.code} />
      <CodeHead code={code} onOpen={props.onOpen} />
      <td className={classes(styles.figure, styles.discount)}>{discountOf(code)}</td>
      <td className={givesWay(COVERS)}>{coversOf(code)}</td>
      <td className={classes(styles.day, givesWay(ENDS))}>{endsOf(code, today)}</td>
      <StateCell code={code} today={today} />
      <td className={styles.figure}>
        {usesOf(code)}
        <CellDetail once={LAST_USED}>
          {code.last_used === null ? (
            <NoValue />
          ) : (
            <span className={styles.day}>{copy.last(plainDate(indiaDate(code.last_used)))}</span>
          )}
        </CellDetail>
      </td>
      <td className={styles.figure}>{quantity(code.clients)}</td>
      <td className={styles.figure}>
        {sumOrNone(code.given)}
        <CellDetail once={REVENUE} name={columns.paid}>
          {sumOrNone(code.paid)}
        </CellDetail>
      </td>
      <td className={classes(styles.figure, givesWay(REVENUE))}>{sumOrNone(code.paid)}</td>
      <td className={classes(styles.day, givesWay(LAST_USED))}>{dayOf(code.last_used)}</td>
    </tr>
  );
}

/** As the table narrows: what a code applies to goes beneath it, the day it ends beneath where it stands and its last
 * use beneath how many; then its revenue beneath what it gave. */
const COVERS = "early";
const ENDS = "early";
const LAST_USED = "early";
const REVENUE = "first";

/** The table's columns; Clients has no total, since one client may have used two codes. */
const COLUMNS: readonly Column<DiscountCode>[] = [
  { label: columns.code, sort: (code) => code.code },
  { label: columns.discount, figure: true, width: "short" },
  { label: columns.covers, choice: coversOf, width: "state", givesWay: COVERS },
  { label: columns.ends, sort: (code) => code.expires_on ?? "9999-12-31", width: "short", givesWay: ENDS },
  { label: columns.state, width: "short" },
  {
    label: columns.uses,
    sort: (code) => code.uses,
    total: (codes) => quantity(sumOf(codes, (code) => code.uses)),
    figure: true,
    width: "count",
  },
  { label: columns.clients, sort: (code) => code.clients, figure: true, width: "count" },
  {
    label: columns.given,
    sort: (code) => code.given,
    total: (codes) => roundRupees(sumOf(codes, (code) => code.given)),
    figure: true,
    width: "short",
  },
  {
    label: columns.paid,
    sort: (code) => code.paid,
    total: (codes) => roundRupees(sumOf(codes, (code) => code.paid)),
    figure: true,
    width: "short",
    givesWay: REVENUE,
  },
  { label: columns.lastUsed, sort: (code) => code.last_used ?? "", width: "short", givesWay: LAST_USED },
];

/** What is done to the codes chosen: those nothing has taken deleted, the rest still on switched off; at a desk. */
function useCodeActions(onChanged: () => Promise<void>): readonly ChosenAction<DiscountCode>[] {
  const access = useAccess();
  if (useIsPhone()) return [];
  const refusal = (code: string) => errorText(copy.errors, { code });
  const remove: ChosenAction<DiscountCode> = {
    ...deletingChosen((code: DiscountCode) => code.code),
    reaches: (code) => code.deletable,
    send: (code) => discountCodesApi.deleteDiscountCode(code.id),
    refusal,
    onDone: onChanged,
  };
  const switchOff: ChosenAction<DiscountCode> = {
    icon: VERBS.switchOff,
    tone: "danger",
    ...copy.switchingSeveral,
    ask: (codes) =>
      copy.switchingSeveral.ask(
        codes.map((code) => code.code),
        sumOf(codes, (code) => code.uses),
      ),
    reaches: (code) => !code.deletable && code.switched_off === null,
    send: (code) => discountCodesApi.switchOffDiscountCode(code.id),
    refusal,
    onDone: onChanged,
  };
  return [
    ...(access.mayCall("POST /api/discount-codes/{id}/delete") ? [remove] : []),
    ...(access.mayCall("POST /api/discount-codes/{id}/off") ? [switchOff] : []),
  ];
}

/** What narrows the codes, before they come. */
export const CodesFilters = ({ finding }: { finding: ReactNode }) => (
  <WaitingFilters columns={COLUMNS} label={copy.narrow} finding={finding} />
);

/**
 * The codes in a view: sorted by any column, narrowed by what they apply to; a view with none says so. Drawn where no
 * code is listed at all too (`none`), so what was typed above it, and what deleting the last of them came to, stay.
 */
export function CodesTable(props: {
  codes: readonly DiscountCode[];
  /** Why no code is listed, in any view; null where some are. */
  none: string | null;
  today: string;
  /** Whether the list holds every code there is to show; one cut short has no total. */
  whole: boolean;
  /** Which of them are listed, a chip each. */
  views: ReactNode;
  /** The way to a code not listed, by how it starts. */
  finding: ReactNode;
  onOpen: (id: string) => void;
  /** Reads the list again, once codes chosen are deleted or switched off. */
  onChanged: () => Promise<void>;
}) {
  const view = useTableView(props.codes, COLUMNS);
  const choosing = useChoosing(view.shown, (code) => code.id, useCodeActions(props.onChanged));
  return (
    <>
      {props.views}
      <Narrowing view={view} label={copy.narrow} finding={props.finding} />
      <ChosenActions choosing={choosing} />
      {props.none !== null && <Note>{props.none}</Note>}
      {props.none === null && props.codes.length === 0 && <EmptyState look="panel" line={copy.noneShown} />}
      {props.codes.length > 0 && (
        <>
          <TableScroll labelledBy="discount-codes">
            <Table className={styles.table}>
              <thead>
                <tr>
                  <ChooseHead choosing={choosing} />
                  <SortHeads view={view} />
                </tr>
              </thead>
              <tbody>
                {view.shown.map((code) => (
                  <CodeRow key={code.id} code={code} today={props.today} choosing={choosing} onOpen={props.onOpen} />
                ))}
              </tbody>
              {props.whole && <TableTotal view={view} before={choosing.columns} />}
            </Table>
          </TableScroll>
          <TableEnd view={view} />
        </>
      )}
    </>
  );
}
