// Partners who send us clients on their own code (docs/decisions/0123-partner-referral-channels.md): each with its
// link, what its friend gets, its commission per fit, and what has come through it. A row opens its record beside the
// list, where each term changes where it reads (docs/decisions/0212-editing-in-place.md).

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { EmptyState } from "@maneman/ui/EmptyState";
import { Toast } from "@maneman/ui/Toast";
import { PageActions } from "../frame/PageHead.tsx";
import { NoValue } from "@maneman/ui/NoValue";
import { Panel } from "@maneman/ui/Panel";
import { CellDetail, givesWay, Table, TableScroll } from "@maneman/ui/Table";
import { ViewRows } from "@maneman/ui/ListRow";
import { useIsPhone } from "../lib/media.ts";
import { ListTotal, Narrowing, SortHeads, TableEnd, TableTotal } from "@maneman/ui/TableTools";
import { useTableView, type Column } from "@maneman/ui/useTableView";
import { TextButton, TextLink } from "@maneman/ui/TextLink";
import { classes } from "@maneman/ui/classes";
import { useLoad } from "@maneman/ui/useLoad";
import { quantity, sumOf } from "@maneman/web-kit/figures";
import { areaWhole, dotsKept } from "@maneman/web-kit/kept-whole";
import { rupees } from "@maneman/web-kit/money";
import { useState } from "react";
import { type Partner, type Partners as PartnerList } from "../api.ts";
import { DrawerButton } from "@maneman/ui/DrawerButton";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { BOOKING_URL } from "../content/common.ts";
import { partners as copy } from "../content/partners.ts";
import { useAccess } from "../lib/access.ts";
import { useSaid } from "../lib/said.ts";
import { PanelLoading, PanelFailed } from "@maneman/ui/States";
import { AddPartner } from "./PartnerForm.tsx";
import { PartnerRecord } from "./PartnerRecord.tsx";
import styles from "./partners.module.css";
import { referralsApi } from "./referrals-api.ts";

/** The site the partner's link opens: the environment's own. */
const SITE = new URL(BOOKING_URL[import.meta.env.MM_ENV]);

const heads = copy.columns;

/** As the table narrows: the commission beneath the partner, and what opened its link beneath the link; then the link
 * less our own site's name, those fitted beneath those booked, and Paused on a line of its own. */
const COMMISSION = "early";
const OPENS = "early";
const HOST = "first";
const FITTED = "first";
const PAUSED = "first";

function PartnerRow({ partner, onOpen }: { partner: Partner; onOpen: () => void }) {
  const paused = partner.paused_at !== null;
  return (
    <tr>
      <th scope="row" className={styles.name}>
        <TextButton compact aria-label={copy.open(partner.name)} onClick={onOpen}>
          {areaWhole(partner.name)}
        </TextButton>
        {paused && (
          <span className={givesWay(COMMISSION)}>
            <CellDetail>{copy.paused}</CellDetail>
          </span>
        )}
        <CellDetail once={COMMISSION} name={heads.commission}>
          {rupees(partner.commission)}
          {paused && <span className={givesWay(PAUSED)}>{dotsKept(` · ${copy.paused}`)}</span>}
        </CellDetail>
        {paused && <CellDetail once={PAUSED}>{copy.paused}</CellDetail>}
      </th>
      <td>
        <TextLink href={`${SITE.origin}/r/${partner.code}`} newTab>
          <span>
            <span className={givesWay(HOST)}>{SITE.host}</span>
            {copy.link("", partner.code)}
          </span>
        </TextLink>
        <CellDetail once={OPENS} name={heads.opens}>
          {quantity(partner.opens)}
        </CellDetail>
      </td>
      <td className={classes(styles.figure, givesWay(OPENS))}>{quantity(partner.opens)}</td>
      <td>
        {copy.friendGets(partner.friend_visits, partner.valid_days)}
        <CellDetail name={heads.discount}>{partner.discount_code ?? <NoValue />}</CellDetail>
      </td>
      <td className={classes(styles.figure, givesWay(COMMISSION))}>{rupees(partner.commission)}</td>
      <td className={styles.figure}>
        {quantity(partner.referred)}
        <CellDetail once={FITTED} name={heads.fitted}>
          {quantity(partner.fitted)}
        </CellDetail>
      </td>
      <td className={classes(styles.figure, givesWay(FITTED))}>{quantity(partner.fitted)}</td>
      <td className={styles.figure}>{rupees(partner.earned)}</td>
      <td className={styles.figure}>{rupees(partner.owed)}</td>
    </tr>
  );
}

/** A column of counts, with what they come to. */
const countOf = (label: string, of: (row: Partner) => number): Column<Partner> => ({
  label,
  sort: of,
  total: (rows) => quantity(sumOf(rows, of)),
  figure: true,
  width: "count",
});

/** A column of money, with what it comes to. */
const moneyOf = (label: string, of: (row: Partner) => number): Column<Partner> => ({
  label,
  sort: of,
  total: (rows) => rupees(sumOf(rows, of)),
  figure: true,
  width: "short",
});

/** Every column sorts; a commission is each partner's own for one fit, so it has no total. */
const COLUMNS: readonly Column<Partner>[] = [
  { label: heads.name, sort: (row) => row.name },
  { label: heads.link, sort: (row) => row.code },
  { ...countOf(heads.opens, (row) => row.opens), givesWay: OPENS },
  { label: heads.friend, sort: (row) => row.friend_visits, width: "short" },
  { label: heads.commission, sort: (row) => row.commission, figure: true, width: "short", givesWay: COMMISSION },
  countOf(heads.referred, (row) => row.referred),
  { ...countOf(heads.fitted, (row) => row.fitted), givesWay: FITTED },
  moneyOf(heads.earned, (row) => row.earned),
  moneyOf(heads.owed, (row) => row.owed),
];

/** Their name as drawn, and that they are paused. */
function titleOf(partner: Partner): string {
  const name = areaWhole(partner.name);
  return partner.paused_at === null ? name : `${name} · ${copy.paused}`;
}

function PartnerTable({ list, onOpen }: { list: PartnerList; onOpen: (id: string) => void }) {
  const view = useTableView(list.channels, COLUMNS, {
    search: (row) => `${row.name} ${row.code} ${row.discount_code ?? ""}`,
  });
  const phone = useIsPhone();
  if (phone) {
    return (
      <>
        <Narrowing view={view} label={copy.find} />
        <ViewRows
          rows={view.shown}
          label={copy.title}
          row={(partner) => ({
            key: partner.id,
            title: titleOf(partner),
            meta: copy.phone.figures(partner.referred, partner.fitted),
            end: rupees(partner.owed),
            endTone: partner.owed > 0 ? "attention" : "muted",
            label: copy.open(partner.name),
            onClick: () => {
              onOpen(partner.id);
            },
          })}
        />
        <ListTotal view={view} />
        <TableEnd view={view} />
      </>
    );
  }
  return (
    <>
      <Narrowing view={view} label={copy.find} />
      <TableScroll labelledBy="partners">
        <Table>
          <thead>
            <tr>
              <SortHeads view={view} />
            </tr>
          </thead>
          <tbody>
            {view.shown.map((partner) => (
              <PartnerRow
                key={partner.id}
                partner={partner}
                onOpen={() => {
                  onOpen(partner.id);
                }}
              />
            ))}
          </tbody>
          <TableTotal view={view} />
        </Table>
      </TableScroll>
      <TableEnd view={view} />
    </>
  );
}

export function Partners() {
  const [loaded, retry] = useLoad(referralsApi.partners);
  /** The list as the last change left it, so the panel follows a change without reading it again. */
  const [changed, setChanged] = useState<PartnerList | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [said, say] = useSaid();
  const mayAdd = useAccess().mayCall("POST /api/referral-channels");
  if (loaded.state === "loading") return <PanelLoading />;
  if (loaded.state === "failed") return <PanelFailed onRetry={retry} requestId={loaded.requestId} />;
  const list = changed ?? loaded.value;
  const opened = list.channels.find((each) => each.id === open);
  return (
    <>
      <PageActions>
        {mayAdd && (
          <DrawerButton icon={ACTION_ICONS.plus} primary label={copy.add} title={copy.form.addTitle}>
            {(close) => (
              <AddPartner
                limits={list.limits}
                onAdded={(next) => {
                  setChanged(next);
                  say(copy.added);
                  close();
                }}
                onCancel={close}
              />
            )}
          </DrawerButton>
        )}
      </PageActions>
      <Panel titleId="partners" title={copy.title}>
        {said !== null && <Toast key={said.nth}>{said.words}</Toast>}
        {list.channels.length === 0 ? (
          <EmptyState look="panel" line={copy.none} />
        ) : (
          <PartnerTable
            list={list}
            onOpen={(id) => {
              setOpen(id);
              say(null);
            }}
          />
        )}
        {opened !== undefined && (
          <FormDrawer
            title={opened.name}
            onClose={() => {
              setOpen(null);
            }}
          >
            <PartnerRecord partner={opened} list={list} site={SITE} onSaved={setChanged} />
          </FormDrawer>
        )}
      </Panel>
    </>
  );
}
