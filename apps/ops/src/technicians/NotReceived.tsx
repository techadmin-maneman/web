// What a technician marked not received, on their Kit tab and on the page of one switched off: found back where it was
// sent from, or lost, each asked before the stock's count moves (docs/decisions/0378-tools-and-kits.md).

import { VERBS } from "@maneman/brand/action-icons";
import { RowButton } from "@maneman/ui/Button";
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { ListRow, ListRows } from "@maneman/ui/ListRow";
import { Panel } from "@maneman/ui/Panel";
import { ACTIONS, columnWidth, FIGURE, RowActions, RowHead, Table } from "@maneman/ui/Table";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { WholeWords } from "@maneman/ui/WholeWords";
import { indiaDate } from "@maneman/web-kit/dates";
import { inSkus } from "@maneman/web-kit/figures";
import { keptWhole } from "@maneman/web-kit/kept-whole";
import { plainDay } from "@maneman/web-kit/plain-date";
import { errorText } from "@maneman/web-kit/refusal";
import { useRef, useState, type ReactElement } from "react";
import { kits } from "../content/kits.ts";
import { tools as toolWords } from "../content/tools.ts";
import { kitsApi, type TechnicianItems } from "../kit-templates/index.ts";
import { useAccess } from "../lib/access.ts";
import { useHeadingAfter } from "../lib/heading-after.ts";
import { heardOfAdd } from "../lib/may-be-in.ts";
import { useIsPhone } from "../lib/media.ts";
import type { Emptied, Props } from "./KitPanels.tsx";
import styles from "./technician-kit.module.css";

const copy = kits.tab;
const columns = copy.columns;

type NotReceivedItem = TechnicianItems["not_received"][number];

/** A tool by its label: "Hair dryer, T-0004". */
const nameOf = (item: NotReceivedItem): string =>
  item.label === null ? item.name : copy.labelled(item.name, item.label);

/** A tool is counted in itself. */
const amountOf = (item: NotReceivedItem): string =>
  item.label === null ? inSkus(item.quantity, item) : String(item.quantity);

const sentIn = (item: NotReceivedItem): string => item.template ?? (item.kind === "kit" ? copy.kit : copy.items);

const sentOn = (item: NotReceivedItem): string => plainDay(indiaDate(item.sent_at));

type Outcome = "back" | "lost";

/** An item found back where it was sent from, for those who reach it there, or lost: each asked first. */
function SettleButtons(props: { readonly item: NotReceivedItem; readonly onAsk: (outcome: Outcome) => void }) {
  const { item, onAsk } = props;
  return (
    <RowActions>
      {item.back_to !== null && (
        <RowButton
          icon={VERBS.giveBack}
          onClick={() => {
            onAsk("back");
          }}
        >
          {copy.back(nameOf(item), item.back_to)}
        </RowButton>
      )}
      <RowButton
        icon={VERBS.writeOff}
        onClick={() => {
          onAsk("lost");
        }}
      >
        {copy.lost(nameOf(item))}
      </RowButton>
    </RowActions>
  );
}

/** Asked before an item moves the stock's count: how many, for what is counted, as a tool is one by its label. */
function SettleQuestion(props: {
  readonly item: NotReceivedItem;
  readonly outcome: Outcome;
  readonly onYes: () => Promise<string | null>;
  readonly onNo: () => void;
}) {
  const { item, outcome, onYes, onNo } = props;
  const body = item.label === null ? amountOf(item) : undefined;
  if (outcome === "back" && item.back_to !== null) {
    const title = `${copy.back(nameOf(item), item.back_to)}?`;
    return <ConfirmSheet act="stock.back" yes={toolWords.found.open} {...{ title, body, onYes, onNo }} />;
  }
  const title = `${copy.lost(nameOf(item))}?`;
  return <ConfirmSheet act="stock.lost" yes={toolWords.lost.confirm} tone="danger" {...{ title, body, onYes, onNo }} />;
}

function NotReceivedTable(props: {
  readonly items: readonly NotReceivedItem[];
  /** What settles an item, for those who may. */
  readonly buttons: ((item: NotReceivedItem) => ReactElement) | null;
}) {
  const { items, buttons } = props;
  const phone = useIsPhone();
  if (phone) {
    return (
      <ListRows label={copy.notReceived} inPanel>
        {items.map((item) => (
          <ListRow
            key={item.transfer_id}
            title={<WholeWords text={keptWhole(nameOf(item))} />}
            meta={copy.sentMeta(sentIn(item), sentOn(item))}
            end={amountOf(item)}
            endTone="plain"
            action={buttons?.(item)}
          />
        ))}
      </ListRows>
    );
  }
  return (
    <Table className={styles.sent}>
      <thead>
        <tr>
          <th scope="col">{columns.item}</th>
          <th scope="col" className={columnWidth("amount")}>
            {columns.quantity}
          </th>
          <th scope="col">{columns.sentIn}</th>
          <th scope="col" className={columnWidth("short")}>
            {columns.sent}
          </th>
          {buttons !== null && (
            <th scope="col" className={columnWidth("fit")}>
              <VisuallyHidden>{columns.actions}</VisuallyHidden>
            </th>
          )}
        </tr>
      </thead>
      <tbody>
        {items.map((item) => (
          <tr key={item.transfer_id}>
            <RowHead>
              <WholeWords text={keptWhole(nameOf(item))} />
            </RowHead>
            <td className={FIGURE}>{amountOf(item)}</td>
            <td>{sentIn(item)}</td>
            <td>{sentOn(item)}</td>
            {buttons !== null && <td className={ACTIONS}>{buttons(item)}</td>}
          </tr>
        ))}
      </tbody>
    </Table>
  );
}

/** What they marked not received, until it is found or lost. */
export function NotReceived(props: Props & Emptied & { readonly items: readonly NotReceivedItem[] }) {
  const { technician, items } = props;
  const heading = useRef<HTMLHeadingElement>(null);
  const settled = useHeadingAfter(heading);
  const [asked, setAsked] = useState<{ readonly item: NotReceivedItem; readonly outcome: Outcome } | null>(null);
  const maySettle = useAccess().mayCall("POST /api/technicians/{id}/kit/not-received/{transfer}");
  const settle = async ({ item, outcome }: NonNullable<typeof asked>) => {
    const answer = heardOfAdd(await kitsApi.settle(technician.id, item.transfer_id, outcome));
    if (!answer.ok) return errorText(copy.settleErrors, answer);
    setAsked(null);
    props.onKit(answer.body, outcome === "lost" ? copy.lostSaid : copy.backSaid);
    if (answer.body.not_received.length === 0) props.onEmptied(item.transfer_id);
    else settled(item.transfer_id);
    return null;
  };
  const buttons = (item: NotReceivedItem) => (
    <SettleButtons
      item={item}
      onAsk={(outcome) => {
        setAsked({ item, outcome });
      }}
    />
  );
  return (
    <Panel titleId="kit-not-received" title={copy.notReceived} count={items.length} headingRef={heading}>
      <NotReceivedTable items={items} buttons={maySettle ? buttons : null} />
      {asked !== null && (
        <SettleQuestion
          {...asked}
          onYes={() => settle(asked)}
          onNo={() => {
            setAsked(null);
          }}
        />
      )}
    </Panel>
  );
}
