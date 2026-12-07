import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Badge } from "@maneman/ui/Badge";
import { DrawerButton } from "@maneman/ui/DrawerButton";
import { EmptyState } from "@maneman/ui/EmptyState";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { NoValue } from "@maneman/ui/NoValue";
import { Panel } from "@maneman/ui/Panel";
import { RowHead } from "@maneman/ui/RowHead";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { FIGURE, Table, TableScroll } from "@maneman/ui/Table";
import { Narrowing, SortHeads, TableEnd } from "@maneman/ui/TableTools";
import { TextButton } from "@maneman/ui/TextLink";
import { Toast } from "@maneman/ui/Toast";
import { useLoad } from "@maneman/ui/useLoad";
import { useTableView, type Column } from "@maneman/ui/useTableView";
import { indiaDate, listDate, yearInIndia } from "@maneman/web-kit/dates";
import { apiNow } from "@maneman/web-kit/clock";
import { quantity } from "@maneman/web-kit/figures";
import { rupees } from "@maneman/web-kit/money";
import { useState } from "react";
import form from "@maneman/ui/forms.module.css";
import { campaignLinks as copy } from "../content/campaign-links.ts";
import { PageActions, useHeaderSub } from "../frame/PageHead.tsx";
import { useAccess } from "../lib/access.ts";
import { useSaid } from "../lib/said.ts";
import { campaignLinksApi, type CampaignLink, type CampaignLinks } from "./campaign-links-api.ts";
import { OfferForm, SocietyForm } from "./CampaignLinkForms.tsx";
import { LinkRecord } from "./LinkRecord.tsx";
import styles from "./campaign-links.module.css";

const dayOf = (at: string) => listDate(indiaDate(at), yearInIndia(apiNow()));

const madeOn = (link: CampaignLink) => dayOf(link.created_at);

const stateOf = (link: CampaignLink) => (link.retired_at === null ? "live" : "retired");

const STATE_TONES = { live: "done", retired: "neutral" } as const;

const COLUMNS: readonly Column<CampaignLink>[] = [
  { label: copy.columns.name, sort: (link) => link.name },
  { label: copy.columns.state, choice: (link) => copy.states[stateOf(link)], width: "state" },
  { label: copy.columns.kind, sort: (link) => link.kind, choice: (link) => copy.kinds[link.kind], width: "short" },
  { label: copy.columns.link, sort: (link) => link.short_link },
  { label: copy.columns.code, sort: (link) => link.code, width: "short" },
  { label: copy.columns.discount, sort: (link) => link.discount_code ?? "", width: "short" },
  { label: copy.columns.spent, sort: (link) => link.spent, figure: true, width: "amount" },
  { label: copy.columns.touches, sort: (link) => link.touches, figure: true, width: "count" },
  { label: copy.columns.people, sort: (link) => link.people, figure: true, width: "count" },
  { label: copy.columns.made, sort: (link) => link.created_at, width: "short" },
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
    </RowHead>
  );
}

function LinksTable(props: { links: readonly CampaignLink[]; onOpen: (id: string) => void }) {
  const view = useTableView(props.links, COLUMNS, {
    search: (link) => `${link.name} ${link.code} ${link.utm_campaign}`,
  });
  if (props.links.length === 0) return <EmptyState look="panel" line={copy.none} />;
  return (
    <>
      <Narrowing view={view} label={copy.find} />
      <TableScroll labelledBy="campaign-links">
        <Table>
          <thead>
            <tr>
              <SortHeads view={view} />
            </tr>
          </thead>
          <tbody>
            {view.shown.map((link) => (
              <tr key={link.id}>
                <LinkHead link={link} onOpen={props.onOpen} />
                <td>
                  <Badge tone={STATE_TONES[stateOf(link)]}>{copy.states[stateOf(link)]}</Badge>
                </td>
                <td>{copy.kinds[link.kind]}</td>
                <td>{link.short_link}</td>
                <td>{link.code}</td>
                <td>{link.discount_code ?? <NoValue />}</td>
                <td className={FIGURE}>{rupees(link.spent)}</td>
                <td className={FIGURE}>{quantity(link.touches)}</td>
                <td className={FIGURE}>{quantity(link.people)}</td>
                <td className={styles.day}>{madeOn(link)}</td>
              </tr>
            ))}
          </tbody>
        </Table>
      </TableScroll>
      <TableEnd view={view} />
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
