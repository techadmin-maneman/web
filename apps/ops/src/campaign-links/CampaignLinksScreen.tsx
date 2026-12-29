import { VERBS } from "@maneman/brand/action-icons";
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
import { Drawer } from "@maneman/ui/Drawer";
import { NoValue } from "@maneman/ui/NoValue";
import { Panel } from "@maneman/ui/Panel";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { CellDetail, FIGURE, givesWay, RowHead, Table, TableScroll } from "@maneman/ui/Table";
import { Narrowing, SortHeads, TableEnd, TableTotal, type FootRow } from "@maneman/ui/TableTools";
import { TextButton } from "@maneman/ui/TextLink";
import { Toast } from "@maneman/ui/Toast";
import { useLiveLoad } from "@maneman/ui/useLoad";
import { useTableView, type Column } from "@maneman/ui/useTableView";
import { classes } from "@maneman/ui/classes";
import { roundRupees } from "@maneman/web-kit/money";
import { indiaDate, listDate, yearInIndia } from "@maneman/web-kit/dates";
import { apiNow } from "@maneman/web-kit/clock";
import { quantity, sumOf } from "@maneman/web-kit/figures";
import { errorText } from "@maneman/web-kit/refusal";
import { useState } from "react";
import form from "@maneman/ui/forms.module.css";
import { campaignLinks as copy } from "../content/campaign-links.ts";
import { PageActions, useHeaderSub } from "../frame/PageHead.tsx";
import { NAMING_A_LINKS_PEOPLE, useAccess } from "../lib/access.ts";
import { useIsPhone } from "../lib/media.ts";
import { useSaid } from "../lib/said.ts";
import { campaignLinksApi, type CampaignLink, type CampaignLinks } from "./campaign-links-api.ts";
import { OfferForm, SocietyForm } from "./CampaignLinkForms.tsx";
import { LinkRecord } from "./LinkRecord.tsx";
import { LinkPeople, OtherPeople, ReferredPeople } from "./PeopleDrawer.tsx";
import styles from "./campaign-links.module.css";
import { WaitingAction } from "../lib/PanelWaits.tsx";
import { STATE_TONES } from "../lib/state-tones.ts";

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

const TONES = { live: STATE_TONES.offer.on, retired: STATE_TONES.offer.off };

/** As the table narrows: its kind goes beneath the link's name, its discount beneath its address, its people beneath its
 * visits and the day it was made beneath where it stands; then its code beneath its address too, which loses its host. */
const KIND = "early";
const DISCOUNT = "early";
const PEOPLE = "early";
const MADE = "early";
const CODE = "first";
const HOST = "first";

/** The table's columns; People adds up, as each person is on one link alone. */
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
    total: (links) => roundRupees(sumOf(links, (link) => link.spent)),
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
  {
    label: copy.columns.people,
    sort: (link) => link.people,
    total: (links) => quantity(sumOf(links, (link) => link.people)),
    figure: true,
    width: "count",
    givesWay: PEOPLE,
  },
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
    icon: VERBS.retire,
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

/** What a figure of people opens: a link's, by its ID, those referred, or those neither brought. */
type PeopleOpened = { readonly link: string } | "referred" | "neither";

/** Opens the people a figure counts; null where the caller may not see who they are. */
type OpenPeople = ((opened: PeopleOpened) => void) | null;

/** How many people, opening the list of them; nobody, or people the caller may not see, a figure alone. */
function People(props: { count: number; of: PeopleOpened; name: string; onOpen: OpenPeople }) {
  const { count, of, onOpen } = props;
  if (count === 0 || onOpen === null) return <>{quantity(count)}</>;
  return (
    <TextButton
      compact
      tight="figure"
      aria-label={props.name}
      aria-haspopup="dialog"
      onClick={() => {
        onOpen(of);
      }}
    >
      {quantity(count)}
    </TextButton>
  );
}

/** Beneath the links' total: those on no link, and everyone; while the table holds every link. */
function footOf(counts: CampaignLinks["people"], onOpen: OpenPeople): readonly FootRow[] {
  const { referred, neither, everyone } = counts;
  const column = copy.columns.people;
  return [
    {
      ...copy.foot.referrals,
      column,
      figure: <People count={referred} of="referred" name={copy.people.ofReferrals(referred)} onOpen={onOpen} />,
    },
    {
      ...copy.foot.neither,
      column,
      figure: <People count={neither} of="neither" name={copy.people.ofNeither(neither)} onOpen={onOpen} />,
    },
    { label: copy.foot.everyone, column, figure: quantity(everyone), sum: true },
  ];
}

function LinkCells({ link, onPeople }: { link: CampaignLink; onPeople: OpenPeople }) {
  const people = (
    <People
      count={link.people}
      of={{ link: link.id }}
      name={copy.peopleFrom(link.people, link.name)}
      onOpen={onPeople}
    />
  );
  return (
    <>
      <td>
        <Badge tone={TONES[stateOf(link)]}>{copy.states[stateOf(link)]}</Badge>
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
      <td className={FIGURE}>{link.spent === 0 ? <NoValue /> : roundRupees(link.spent)}</td>
      <td className={FIGURE}>
        {quantity(link.touches)}
        <CellDetail once={PEOPLE} name={copy.columns.people}>
          {people}
        </CellDetail>
      </td>
      <td className={classes(FIGURE, givesWay(PEOPLE))}>{people}</td>
      <td className={classes(styles.day, givesWay(MADE))}>{madeOn(link)}</td>
    </>
  );
}

function LinksTable(props: { list: CampaignLinks; onOpen: (id: string) => void; onPeople: OpenPeople }) {
  const { links, people } = props.list;
  const view = useTableView(links, COLUMNS, {
    search: (link) => `${link.name} ${link.code} ${link.utm_campaign}`,
  });
  const choosing = useChoosing(view.shown, (link) => link.id, useLinkActions());
  return (
    <>
      {links.length > 0 && <Narrowing view={view} label={copy.find} />}
      <ChosenActions choosing={choosing} />
      {links.length === 0 ? (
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
                    <LinkCells link={link} onPeople={props.onPeople} />
                  </tr>
                ))}
              </tbody>
              <TableTotal
                view={view}
                label={view.narrowed ? undefined : copy.foot.links}
                before={choosing.columns}
                rows={view.narrowed ? [] : footOf(people, props.onPeople)}
              />
            </Table>
          </TableScroll>
          <TableEnd view={view} />
        </>
      )}
    </>
  );
}

/** The people a figure opened, beside the list; nothing for a link deleted meanwhile. */
function OpenedPeople(props: { opened: PeopleOpened; list: CampaignLinks; onClose: () => void }) {
  const { opened, list, onClose } = props;
  if (opened === "referred") return <ReferredPeople figure={list.people.referred} onClose={onClose} />;
  if (opened === "neither") return <OtherPeople figure={list.people.neither} onClose={onClose} />;
  const link = list.links.find(({ id }) => id === opened.link);
  return link && <LinkPeople id={link.id} name={link.name} figure={link.people} onClose={onClose} />;
}

/** A link's record, beside the list. */
function OpenLink(props: { link: CampaignLink; onClose: () => void; onDone: (said: string) => void }) {
  const { link } = props;
  return (
    <Drawer title={link.name} onClose={props.onClose}>
      <LinkRecord
        link={link}
        days={{
          made: madeOn(link),
          held: link.held_date === null ? null : listDate(link.held_date, yearInIndia(apiNow())),
          retired: link.retired_at === null ? null : dayOf(link.retired_at),
        }}
        onDone={props.onDone}
      />
    </Drawer>
  );
}

function Making({ list, onMade }: { list: CampaignLinks; onMade: () => void }) {
  return (
    <PageActions>
      <DrawerButton variant="primary" label={copy.newSociety}>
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
      <DrawerButton icon={VERBS.add} label={copy.newOffer}>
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
  const [people, setPeople] = useState<PeopleOpened | null>(null);
  const [said, say] = useSaid();
  const access = useAccess();
  const seesPeople = access.mayCall("GET /api/campaign-links/{id}/people") && access.reaches(NAMING_A_LINKS_PEOPLE);
  const mayMake = access.mayCall("POST /api/campaign-links");
  const links = loaded.state === "loaded" ? loaded.value.links : [];
  const live = links.filter((link) => link.retired_at === null).length;
  useHeaderSub(live === 0 ? undefined : copy.live(live));
  const opened = links.find((link) => link.id === open);
  return (
    <div className={form.screen}>
      <WaitingAction loaded={loaded} label={copy.newSociety} may={mayMake} />
      <WaitingAction loaded={loaded} label={copy.newOffer} icon={VERBS.add} may={mayMake} />
      {loaded.state === "loaded" && mayMake && <Making list={loaded.value} onMade={refresh} />}
      <Panel titleId="campaign-links" title={copy.title}>
        {said !== null && <Toast key={said.nth}>{said.words}</Toast>}
        {loaded.state === "loading" && <PanelLoading />}
        {loaded.state === "failed" && <PanelFailed onRetry={retry} requestId={loaded.requestId} />}
        {loaded.state === "loaded" && (
          <LinksTable
            list={loaded.value}
            onOpen={(id) => {
              say(null);
              setOpen(id);
            }}
            onPeople={seesPeople ? setPeople : null}
          />
        )}
        {loaded.state === "loaded" && people !== null && (
          <OpenedPeople
            opened={people}
            list={loaded.value}
            onClose={() => {
              setPeople(null);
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
