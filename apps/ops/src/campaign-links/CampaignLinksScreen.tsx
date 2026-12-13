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
import { TextButton } from "@maneman/ui/TextLink";
import { Toast } from "@maneman/ui/Toast";
import { useLoad } from "@maneman/ui/useLoad";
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

/** Its address less "https://", so it stands on one line; the record has it whole, to copy. */
const addressOf = (link: CampaignLink) => link.short_link.replace(/^https?:\/\//, "");

const STATE_TONES = { live: "done", retired: "neutral" } as const;

/** As the table narrows: its kind goes beneath the link's name and its discount beneath its address, then its code there
 * too and the day it was made beneath where it stands, then its people beneath its visits. */
const KIND = "early";
const DISCOUNT = "early";
const CODE = "first";
const MADE = "first";
const PEOPLE = "second";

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
    width: "short",
    givesWay: MADE,
  },
];

/** A link by its name, the way its record opens. */
function LinkHead({ link, onOpen }: { link: CampaignLink; onOpen: (id: string) => void }) {
  return (
    <RowHead>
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
        {addressOf(link)}
        <CellDetail once={CODE} name={copy.columns.code}>
          {link.code}
        </CellDetail>
        {link.discount_code !== null && (
          <CellDetail once={DISCOUNT} name={copy.columns.discount}>
            {link.discount_code}
          </CellDetail>
        )}
      </td>
      <td className={givesWay(CODE)}>{link.code}</td>
      <td className={givesWay(DISCOUNT)}>{link.discount_code ?? <NoValue />}</td>
      <td className={FIGURE}>{rupees(link.spent)}</td>
      <td className={FIGURE}>
        {quantity(link.touches)}
        <CellDetail once={PEOPLE} name={copy.columns.people}>
          {quantity(link.people)}
        </CellDetail>
      </td>
      <td className={classes(FIGURE, givesWay(PEOPLE))}>{quantity(link.people)}</td>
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

export function CampaignLinksScreen() {
  const [loaded, retry] = useLoad(campaignLinksApi.list);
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
        <Making list={loaded.value} onMade={retry} />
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
              retry();
            }}
          />
        )}
      </Panel>
    </div>
  );
}
