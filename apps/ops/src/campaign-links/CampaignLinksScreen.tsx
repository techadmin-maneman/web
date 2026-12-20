import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Badge } from "@maneman/ui/Badge";
import {
  ChosenActions,
  ChooseHead,
  ChooseRow,
  deletingChosen,
  useChoosing,
  type ChosenAction,
} from "@maneman/ui/ChosenActions";
import { DrawerButton } from "@maneman/ui/DrawerButton";
import { EmptyState } from "@maneman/ui/EmptyState";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { NoValue } from "@maneman/ui/NoValue";
import { Panel } from "@maneman/ui/Panel";
import { RowHead } from "@maneman/ui/RowHead";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { CellDetail, FIGURE, givesWay, Table, TableScroll } from "@maneman/ui/Table";
import { Narrowing, SortHeads, TableEnd, TableTotal } from "@maneman/ui/TableTools";
import { TextButton, textLinkLook } from "@maneman/ui/TextLink";
import { Toast } from "@maneman/ui/Toast";
import { useLiveLoad } from "@maneman/ui/useLoad";
import { useTableView, type Column } from "@maneman/ui/useTableView";
import { classes } from "@maneman/ui/classes";
import { indiaDate, listDate, yearInIndia } from "@maneman/web-kit/dates";
import { apiNow } from "@maneman/web-kit/clock";
import { quantity, sumOf } from "@maneman/web-kit/figures";
import { rupees } from "@maneman/web-kit/money";
import { errorText } from "@maneman/web-kit/refusal";
import { useState } from "react";
import form from "@maneman/ui/forms.module.css";
import { campaignLinks as copy } from "../content/campaign-links.ts";
import { PageActions, useHeaderSub } from "../frame/PageHead.tsx";
import { OpsLink } from "../frame/Shell.tsx";
import { useAccess } from "../lib/access.ts";
import { useIsPhone } from "../lib/media.ts";
import { useSaid } from "../lib/said.ts";
import { campaignLinksApi, type CampaignLink, type CampaignLinks } from "./campaign-links-api.ts";
import { OfferForm, SocietyForm } from "./CampaignLinkForms.tsx";
import { LinkRecord } from "./LinkRecord.tsx";
import styles from "./campaign-links.module.css";

const dayOf = (at: string) => listDate(indiaDate(at), yearInIndia(apiNow()));

const madeOn = (link: CampaignLink) => dayOf(link.created_at);

const stateOf = (link: CampaignLink) => (link.retired_at === null ? "live" : "retired");

/** The longest address past our site's name that a small laptop's table draws on one line; a longer one wraps. */
const ONE_LINE = 26;

/** Its address less "https://", and as the table narrows less our own site's name, so it stands on one line; the record
 * has it whole, to copy. */
function Address({ link }: { link: CampaignLink }) {
  const { host, pathname } = new URL(link.short_link);
  return (
    <span className={pathname.length > ONE_LINE ? undefined : styles.address}>
      <span className={givesWay(HOST)}>{host}</span>
      {pathname}
    </span>
  );
}

const STATE_TONES = { live: "done", retired: "neutral" } as const;

/** As the table narrows: its kind goes beneath the link's name, its discount beneath its address, its people beneath its
 * visits and the day it was made beneath where it stands; then its code beneath its address too, which loses its host. */
const KIND = "early";
const DISCOUNT = "early";
const PEOPLE = "early";
const MADE = "early";
const CODE = "first";
const HOST = "first";

/** The table's columns; People has no total, since one person may have come through two links. */
const COLUMNS: readonly Column<CampaignLink>[] = [
  { label: copy.columns.name, sort: (link) => link.name },
  { label: copy.columns.state, choice: (link) => copy.states[stateOf(link)], width: "count" },
  {
    label: copy.columns.kind,
    sort: (link) => link.kind,
    choice: (link) => copy.kinds[link.kind],
    width: "count",
    givesWay: KIND,
  },
  { label: copy.columns.link, sort: (link) => link.short_link },
  { label: copy.columns.code, sort: (link) => link.code, width: "count", givesWay: CODE },
  { label: copy.columns.discount, sort: (link) => link.discount_code ?? "", width: "count", givesWay: DISCOUNT },
  {
    label: copy.columns.spent,
    sort: (link) => link.spent,
    total: (links) => rupees(sumOf(links, (link) => link.spent)),
    figure: true,
    width: "short",
  },
  {
    label: copy.columns.touches,
    sort: (link) => link.touches,
    total: (links) => quantity(sumOf(links, (link) => link.touches)),
    figure: true,
    width: "count",
  },
  { label: copy.columns.people, sort: (link) => link.people, figure: true, width: "count", givesWay: PEOPLE },
  {
    label: copy.columns.made,
    sort: (link) => link.created_at,
    day: (link) => indiaDate(link.created_at),
    width: "count",
    givesWay: MADE,
  },
];

/** A link by its name, the way its record opens. */
function LinkHead({ link, onOpen }: { link: CampaignLink; onOpen: (id: string) => void }) {
  return (
    <RowHead wraps>
      <TextButton
        compact
        aria-label={copy.open(link.name)}
        onClick={() => {
          onOpen(link.id);
        }}
      >
        {link.name}
      </TextButton>
      <CellDetail once={KIND}>{copy.kinds[link.kind]}</CellDetail>
    </RowHead>
  );
}

/** What is done to the links chosen: those that converted no one deleted, the rest still live retired; at a desk. */
function useLinkActions(): readonly ChosenAction<CampaignLink>[] {
  const access = useAccess();
  if (useIsPhone()) return [];
  const nameOf = (link: CampaignLink) => link.name;
  const refusal = (code: string) => errorText(copy.errors, { code });
  const remove: ChosenAction<CampaignLink> = {
    ...deletingChosen(nameOf),
    ask: (links) =>
      copy.deletingSeveral(
        links.map(nameOf),
        sumOf(links, (link) => link.touches),
      ),
    reaches: (link) => link.deletable,
    send: (link) => campaignLinksApi.remove(link.id),
    refusal,
  };
  const retire: ChosenAction<CampaignLink> = {
    icon: ACTION_ICONS.archive,
    tone: "danger",
    ...copy.retiringSeveral,
    ask: (links) => copy.retiringSeveral.ask(links.map(nameOf)),
    reaches: (link) => !link.deletable && link.retired_at === null,
    send: (link) => campaignLinksApi.retire(link.id),
    refusal,
  };
  return [
    ...(access.mayCall("DELETE /api/campaign-links/{id}") ? [remove] : []),
    ...(access.mayCall("POST /api/campaign-links/{id}/retire") ? [retire] : []),
  ];
}

/** How many people the link brought, opening Clients narrowed to them; none, a figure alone. */
function People({ link }: { link: CampaignLink }) {
  if (link.people === 0) return <>{quantity(link.people)}</>;
  return (
    <OpsLink
      className={textLinkLook({ compact: true, tight: true })}
      to={`/clients?link=${link.id}`}
      label={copy.peopleFrom(link.people, link.name)}
    >
      {quantity(link.people)}
    </OpsLink>
  );
}

function LinkCells({ link }: { link: CampaignLink }) {
  return (
    <>
      <td>
        <Badge tone={STATE_TONES[stateOf(link)]}>{copy.states[stateOf(link)]}</Badge>
        <CellDetail once={MADE} name={copy.columns.made}>
          {madeOn(link)}
        </CellDetail>
      </td>
      <td className={givesWay(KIND)}>{copy.kinds[link.kind]}</td>
      <td>
        <Address link={link} />
        <CellDetail once={CODE} name={copy.columns.code}>
          {link.code}
        </CellDetail>
        <CellDetail once={DISCOUNT} name={copy.columns.discount}>
          {link.discount_code ?? <NoValue />}
        </CellDetail>
      </td>
      <td className={givesWay(CODE)}>{link.code}</td>
      <td className={givesWay(DISCOUNT)}>{link.discount_code ?? <NoValue />}</td>
      <td className={FIGURE}>{rupees(link.spent)}</td>
      <td className={FIGURE}>
        {quantity(link.touches)}
        <CellDetail once={PEOPLE} name={copy.columns.people}>
          <People link={link} />
        </CellDetail>
      </td>
      <td className={classes(FIGURE, givesWay(PEOPLE))}>
        <People link={link} />
      </td>
      <td className={classes(styles.day, givesWay(MADE))}>{madeOn(link)}</td>
    </>
  );
}

function LinksTable(props: { links: readonly CampaignLink[]; onOpen: (id: string) => void }) {
  const view = useTableView(props.links, COLUMNS, {
    search: (link) => `${link.name} ${link.code} ${link.utm_campaign}`,
  });
  const choosing = useChoosing(view.shown, (link) => link.id, useLinkActions());
  return (
    <>
      {props.links.length > 0 && <Narrowing view={view} label={copy.find} />}
      <ChosenActions choosing={choosing} />
      {props.links.length === 0 ? (
        <EmptyState look="panel" line={copy.none} />
      ) : (
        <>
          <TableScroll labelledBy="campaign-links">
            <Table>
              <thead>
                <tr>
                  <ChooseHead choosing={choosing} />
                  <SortHeads view={view} />
                </tr>
              </thead>
              <tbody>
                {view.shown.map((link) => (
                  <tr key={link.id}>
                    <ChooseRow choosing={choosing} row={link} name={link.name} />
                    <LinkHead link={link} onOpen={props.onOpen} />
                    <LinkCells link={link} />
                  </tr>
                ))}
              </tbody>
              <TableTotal view={view} before={choosing.columns} />
            </Table>
          </TableScroll>
          <TableEnd view={view} />
        </>
      )}
    </>
  );
}

/** A link's record, beside the list. */
function OpenLink(props: { link: CampaignLink; onClose: () => void; onDone: (said: string) => void }) {
  const { link } = props;
  return (
    <FormDrawer title={link.name} onClose={props.onClose}>
      <LinkRecord
        link={link}
        days={{
          made: madeOn(link),
          held: link.held_date === null ? null : listDate(link.held_date, yearInIndia(apiNow())),
          retired: link.retired_at === null ? null : dayOf(link.retired_at),
        }}
        onDone={props.onDone}
      />
    </FormDrawer>
  );
}

function Making({ list, onMade }: { list: CampaignLinks; onMade: () => void }) {
  return (
    <PageActions>
      <DrawerButton icon={ACTION_ICONS.building} primary label={copy.newSociety}>
        {(close) => (
          <SocietyForm
            list={list}
            onMade={() => {
              close();
              onMade();
            }}
            onCancel={close}
          />
        )}
      </DrawerButton>
      <DrawerButton icon={ACTION_ICONS.ticketPercent} label={copy.newOffer}>
        {(close) => (
          <OfferForm
            list={list}
            onMade={() => {
              close();
              onMade();
            }}
            onCancel={close}
          />
        )}
      </DrawerButton>
    </PageActions>
  );
}

/** The list is read again this often, and after each change behind what it shows, so a run over it is never lost. */
const EVERY_MS = 10 * 60_000;

export function CampaignLinksScreen() {
  const { loaded, refresh, retry } = useLiveLoad(campaignLinksApi.list, EVERY_MS);
  const [open, setOpen] = useState<string | null>(null);
  const [said, say] = useSaid();
  const access = useAccess();
  const links = loaded.state === "loaded" ? loaded.value.links : [];
  const live = links.filter((link) => link.retired_at === null).length;
  useHeaderSub(live === 0 ? undefined : copy.live(live));
  const opened = links.find((link) => link.id === open);
  return (
    <div className={form.screen}>
      {loaded.state === "loaded" && access.mayCall("POST /api/campaign-links") && (
        <Making list={loaded.value} onMade={refresh} />
      )}
      <Panel titleId="campaign-links" title={copy.title}>
        {said !== null && <Toast key={said.nth}>{said.words}</Toast>}
        {loaded.state === "loading" && <PanelLoading />}
        {loaded.state === "failed" && <PanelFailed onRetry={retry} requestId={loaded.requestId} />}
        {loaded.state === "loaded" && (
          <LinksTable
            links={links}
            onOpen={(id) => {
              say(null);
              setOpen(id);
            }}
          />
        )}
        {opened !== undefined && (
          <OpenLink
            link={opened}
            onClose={() => {
              setOpen(null);
            }}
            onDone={(words) => {
              setOpen(null);
              say(words);
              refresh();
            }}
          />
        )}
      </Panel>
    </div>
  );
}
