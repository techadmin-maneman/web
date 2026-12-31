// Leads as a table, the next to contact first, each with the button that logs a contact; those lost, why and when they
// are tried again, each with the way back; and on a phone a row each, which opens their page.

import { VERBS } from "@maneman/brand/action-icons";
import { Badge } from "@maneman/ui/Badge";
import { RowButton } from "@maneman/ui/Button";
import { Initials } from "@maneman/ui/Initials";
import { ListRow, ListRows } from "@maneman/ui/ListRow";
import { NoValue } from "@maneman/ui/NoValue";
import { RefusedPress } from "@maneman/ui/Refusal";
import { ACTIONS, CellDetail, givesWay, RowActions, RowHead, rowRule, Table, TableScroll } from "@maneman/ui/Table";
import { textLinkLook } from "@maneman/ui/TextLink";
import { typeLook } from "@maneman/ui/type";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { plainDay } from "@maneman/web-kit/plain-date";
import { apiNow } from "@maneman/web-kit/clock";
import { indiaDate, shortMonth, todayInIndia } from "@maneman/web-kit/dates";
import { areaWhole, dotted, joinedEnds, keptWhole } from "@maneman/web-kit/kept-whole";
import { errorText } from "@maneman/web-kit/refusal";
import { hasName } from "@rules/lib/person-name.ts";
import { PATCH_NAMES } from "@rules/config/patch-kinds.ts";
import { useState, type ReactNode } from "react";
import { clientsApi } from "../clients/index.ts";
import { leads as copy } from "../content/leads.ts";
import { ownPatchList } from "../content/own-patch-list.ts";
import { OpsLink } from "../frame/Shell.tsx";
import { useAccess } from "../lib/access.ts";
import { calledOf } from "../lib/called.ts";
import { lastWords, stepWords } from "../lib/lead-standing.ts";
import { Late } from "../lib/Left.tsx";
import { brandWords, kindWords } from "../lib/own-patch-words.ts";
import { phoneWords } from "../lib/phone.ts";
import { RowEnd } from "../lib/RowEnd.tsx";
import { staffName } from "../lib/who.ts";
import { personPath } from "../route.ts";
import { broughtBy, lastTold, nextTold, sourceWords, whyNext } from "./lead-words.ts";
import type { Lead } from "./leads-api.ts";
import styles from "./leads.module.css";
import { STATE_TONES } from "../lib/state-tones.ts";

const calledFor = (lead: Lead): string => keptWhole(calledOf(lead.name, lead.mobile));

/**
 * As the table narrows, the city goes beneath the name and whoever has them beneath the follow-up; then where they came
 * from beneath the name and their patch beneath the step; then the last contact beneath the step.
 */
export const CITY_AND_OWNER = "early";
export const SOURCE_AND_PATCH = "first";
export const LAST = "second";
/** A lost lead's own words go beneath why they are lost. */
const WORDS = "second";

export function Who({ lead }: { lead: Lead }) {
  const number = hasName(lead.name) ? keptWhole(phoneWords(lead.mobile)) : null;
  return (
    <RowHead
      meta={
        <>
          {number}
          {lead.city !== null && <CellDetail once={CITY_AND_OWNER}>{lead.city}</CellDetail>}
          <CellDetail once={SOURCE_AND_PATCH}>{broughtBy(lead)}</CellDetail>
        </>
      }
      mark={<Initials name={lead.name} small />}
    >
      <OpsLink className={textLinkLook({ compact: true })} to={personPath(lead.id)}>
        {calledFor(lead)}
      </OpsLink>
    </RowHead>
  );
}

/** A value over a quieter line beneath it, where there is one. */
export function Lines({ over, beneath }: { over: ReactNode; beneath: string | null }) {
  return (
    <>
      {over}
      {beneath !== null && <CellDetail>{beneath}</CellDetail>}
    </>
  );
}

const Source = ({ lead }: { lead: Lead }) => (
  <Lines over={sourceWords(lead)} beneath={lead.brought_by === null ? null : areaWhole(lead.brought_by)} />
);

function Patch({ patch }: Pick<Lead, "patch">) {
  if (patch === null) return <span className={typeLook("secondary")}>{copy.filters.patches.not_asked}</span>;
  return (
    <Lines
      over={PATCH_NAMES[patch.kind]}
      beneath={patch.ends_month === null ? null : copy.ends(shortMonth(patch.ends_month))}
    />
  );
}

/** Their patch on one line: "Active, replace due Jan 2027"; "Not asked" until they are. */
function patchWords({ patch }: Lead): string {
  if (patch === null) return copy.filters.patches.not_asked;
  return kindWords(patch);
}

/** Where they stand; `children` are the values of the columns that give way beneath it. */
export function Step({ lead, today, children }: { lead: Lead; today: string; children: ReactNode }) {
  const { last } = lead;
  return (
    <>
      <span className={styles.badges}>
        <Badge tone={STATE_TONES.lead[lead.step]}>{stepWords(lead)}</Badge>
        {!lead.number_checked && <Badge tone={STATE_TONES.client.number_unchecked}>{copy.numberUnchecked}</Badge>}
        {lead.same_as && <Badge tone={STATE_TONES.client.same_as}>{copy.sameAs}</Badge>}
      </span>
      {lead.step === "trying" && lead.tries > 0 && <CellDetail>{copy.tries(lead.tries)}</CellDetail>}
      <CellDetail once={LAST}>
        {last === null ? copy.never : dotted(lastWords(last), lastTold(last.at, today))}
      </CellDetail>
      {children}
    </>
  );
}

export function Last({ last, today }: Pick<Lead, "last"> & { today: string }) {
  if (last === null) return <span className={typeLook("secondary")}>{copy.never}</span>;
  return <Lines over={lastWords(last)} beneath={lastTold(last.at, today)} />;
}

export function Next({ lead, today }: { lead: Lead; today: string }) {
  const { next, owner } = lead;
  return (
    <>
      {next !== null && (
        <Lines
          over={next.late ? <Late>{nextTold(next, today)}</Late> : nextTold(next, today)}
          beneath={whyNext(lead)}
        />
      )}
      {next === null && !lead.no_contact && <NoValue />}
      {lead.no_contact && <CellDetail>{copy.neverContact}</CellDetail>}
      <CellDetail once={CITY_AND_OWNER} name={copy.columns.owner}>
        {owner === null ? copy.page.owner.none : staffName(owner)}
      </CellDetail>
    </>
  );
}

/** Who has them, under Owner: a name, or that nobody has yet. */
export function OwnerCell({ owner }: Pick<Lead, "owner">) {
  return (
    <td className={givesWay(CITY_AND_OWNER)}>
      {owner === null ? (
        <span className={typeLook("secondary")}>{joinedEnds(copy.page.owner.none)}</span>
      ) : (
        staffName(owner)
      )}
    </td>
  );
}

/** The table of leads, whichever it lists: a head for each column, and one for its rows' button where there is one. */
export function LeadTable(props: {
  readonly columns: readonly (readonly [name: string, way?: Parameters<typeof givesWay>[0]])[];
  readonly acts: boolean;
  readonly children: ReactNode;
}) {
  return (
    <TableScroll labelledBy="leads">
      <Table>
        <thead>
          <tr>
            {props.columns.map(([name, way]) => (
              <th key={name} scope="col" className={givesWay(way)}>
                {name}
              </th>
            ))}
            {props.acts && (
              <th scope="col" className={ACTIONS}>
                <VisuallyHidden>{copy.columns.actions}</VisuallyHidden>
              </th>
            )}
          </tr>
        </thead>
        <tbody>{props.children}</tbody>
      </Table>
    </TableScroll>
  );
}

/** The button that logs a contact with the lead, at the row's end. */
export function LogCell({ lead, onLog }: { readonly lead: Lead; readonly onLog: (lead: Lead) => void }) {
  return (
    <td className={ACTIONS}>
      <RowActions>
        <RowButton
          icon={VERBS.logCall}
          aria-label={copy.log.title(calledFor(lead))}
          onClick={() => {
            onLog(lead);
          }}
        >
          {copy.log.open}
        </RowButton>
      </RowActions>
    </td>
  );
}

export function OpenRows(props: { readonly leads: readonly Lead[]; readonly onLog: (lead: Lead) => void }) {
  const words = copy.columns;
  const today = todayInIndia(apiNow());
  const mayLog = useAccess().mayCall("POST /api/leads/{id}/contacts");
  return (
    <LeadTable
      acts={mayLog}
      columns={[
        [words.lead],
        [words.city, CITY_AND_OWNER],
        [words.source, SOURCE_AND_PATCH],
        [words.patch, SOURCE_AND_PATCH],
        [words.step],
        [words.last, LAST],
        [words.next],
        [words.owner, CITY_AND_OWNER],
      ]}
    >
      {props.leads.map((lead) => (
        <tr key={lead.id} className={rowRule(lead.next?.late === true ? "error" : undefined)}>
          <Who lead={lead} />
          <td className={givesWay(CITY_AND_OWNER)}>{lead.city ?? <NoValue />}</td>
          <td className={givesWay(SOURCE_AND_PATCH)}>
            <Source lead={lead} />
          </td>
          <td className={givesWay(SOURCE_AND_PATCH)}>
            <Patch patch={lead.patch} />
          </td>
          <td>
            <Step lead={lead} today={today}>
              <CellDetail once={SOURCE_AND_PATCH} name={copy.columns.patch}>
                {patchWords(lead)}
              </CellDetail>
            </Step>
          </td>
          <td className={givesWay(LAST)}>
            <Last last={lead.last} today={today} />
          </td>
          <td className={styles.whole}>
            <Next lead={lead} today={today} />
          </td>
          <OwnerCell owner={lead.owner} />
          {mayLog && <LogCell lead={lead} onLog={props.onLog} />}
        </tr>
      ))}
    </LeadTable>
  );
}

/** Takes a loss back; why it could not be, at the foot of the window. */
export function Reopen({ lead, onReopened }: { readonly lead: Lead; readonly onReopened: () => void }) {
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, once] = useOneAtATime();
  const reopen = () =>
    once(async () => {
      setFailed(null);
      const answer = await clientsApi.setLost(lead.id, { lost_reason: null });
      if (answer.ok) onReopened();
      else setFailed(answer.code);
    });
  return (
    <>
      {failed !== null && (
        <RefusedPress
          row={calledFor(lead)}
          said={errorText(copy.lost.errors, { code: failed })}
          again={() => void reopen()}
        />
      )}
      <RowButton
        icon={VERBS.restore}
        busy={busy}
        busyLabel={copy.lost.reopening}
        aria-label={copy.lost.reopenLabel(calledFor(lead))}
        onClick={() => void reopen()}
      >
        {copy.lost.reopen}
      </RowButton>
    </>
  );
}

/** The day one lost is tried again, or that they asked us not to; null for one let go. */
export const againTold = ({ lost, no_contact: never }: Lead): string | null => {
  if (never) return copy.askedNot;
  return typeof lost?.try_on === "string" ? keptWhole(plainDay(lost.try_on)) : null;
};

/** Why one is lost, in our words and theirs, the day, and when they are tried again. */
function WhyLost({ lead, lost }: { lead: Lead; lost: NonNullable<Lead["lost"]> }) {
  return (
    <>
      <td>
        {lost.label}
        {lost.objection !== null && <CellDetail once={WORDS}>{lost.objection}</CellDetail>}
      </td>
      <td className={givesWay(WORDS)}>{lost.objection ?? <NoValue />}</td>
      <td className={styles.whole}>{keptWhole(plainDay(indiaDate(lost.at)))}</td>
      <td className={styles.whole}>{againTold(lead) ?? <NoValue />}</td>
    </>
  );
}

export function LostRows(props: { readonly leads: readonly Lead[]; readonly onReopened: () => void }) {
  const words = copy.columns;
  const mayReopen = useAccess().mayCall("POST /api/clients/{id}/lost");
  return (
    <LeadTable
      acts={mayReopen}
      columns={[
        [words.lead],
        [words.city, CITY_AND_OWNER],
        [words.source, SOURCE_AND_PATCH],
        [words.why],
        [words.words, WORDS],
        [words.lostOn],
        [words.again],
      ]}
    >
      {props.leads.map((lead) => (
        <tr key={lead.id}>
          <Who lead={lead} />
          <td className={givesWay(CITY_AND_OWNER)}>{lead.city ?? <NoValue />}</td>
          <td className={givesWay(SOURCE_AND_PATCH)}>
            <Source lead={lead} />
          </td>
          {lead.lost !== null && <WhyLost lead={lead} lost={lead.lost} />}
          {mayReopen && (
            <td className={ACTIONS}>
              <RowActions>
                <Reopen lead={lead} onReopened={props.onReopened} />
              </RowActions>
            </td>
          )}
        </tr>
      ))}
    </LeadTable>
  );
}

/** What a phone's row ends with: the day one was lost, or when they are contacted next. */
function endOf(lead: Lead, today: string): string {
  if (lead.lost !== null) return keptWhole(plainDay(indiaDate(lead.lost.at)));
  return lead.next === null ? copy.filters.followUps.none : nextTold(lead.next, today);
}

/** A service of their own hair patch past due with no visit booked, for a lead not lost. */
export const isServiceOverdue = ({ patch, visit, lost }: Lead, today: string): boolean =>
  lost === null && visit === null && patch !== null && patch.next_service_on !== null && patch.next_service_on < today;

/** What a phone's row says of a lead, beneath their name. */
const metaOf = (lead: Lead, first: readonly (string | null)[] = []): string =>
  dotted(
    ...first,
    lead.lost?.label ?? stepWords(lead),
    lead.city,
    lead.no_contact ? joinedEnds(copy.neverContact) : null,
    lead.number_checked ? null : keptWhole(copy.numberUnchecked),
    lead.same_as ? joinedEnds(copy.sameAs) : null,
  );

/**
 * The same where the list is narrowed to those who wear their own hair patch: first whose it is and when its next
 * service is due, in red once that has passed.
 */
function ownMetaOf(lead: Lead, today: string): ReactNode {
  const { patch } = lead;
  if (patch === null) return metaOf(lead);
  const brand = areaWhole(brandWords(patch));
  const due =
    patch.next_service_on === null ? null : ownPatchList.serviceDue(keptWhole(plainDay(patch.next_service_on)));
  if (due === null || !isServiceOverdue(lead, today)) return metaOf(lead, [brand, due]);
  return (
    <>
      {brand}
      {"\u00a0· "}
      <Late>{due}</Late>
      {"\u00a0· "}
      {metaOf(lead)}
    </>
  );
}

export function PhoneRows({ leads, own }: { readonly leads: readonly Lead[]; readonly own: boolean }) {
  const today = todayInIndia(apiNow());
  return (
    <ListRows label={copy.title} inPanel>
      {leads.map((lead) => {
        const late = lead.next?.late === true;
        const rule = late || (own && isServiceOverdue(lead, today)) ? "error" : undefined;
        return (
          <ListRow
            key={lead.id}
            mark={<Initials name={lead.name} small />}
            title={calledFor(lead)}
            meta={own ? ownMetaOf(lead, today) : metaOf(lead)}
            end={<RowEnd>{endOf(lead, today)}</RowEnd>}
            endTone={late ? STATE_TONES.due.overdue : "muted"}
            rule={rule}
            to={personPath(lead.id)}
          />
        );
      })}
    </ListRows>
  );
}
