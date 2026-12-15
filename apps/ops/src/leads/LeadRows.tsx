// Leads as a table, the next to contact first, each with the button that logs a contact; those lost, why and when they
// are tried again, each with the way back; and on a phone a row each, which opens their page.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Badge } from "@maneman/ui/Badge";
import { Button } from "@maneman/ui/Button";
import { Initials } from "@maneman/ui/Initials";
import { ListRow, ListRows } from "@maneman/ui/ListRow";
import { NoValue } from "@maneman/ui/NoValue";
import { Refusal } from "@maneman/ui/Refusal";
import { RowHead } from "@maneman/ui/RowHead";
import { ACTIONS, CellDetail, givesWay, RowActions, rowRule, Table, TableScroll } from "@maneman/ui/Table";
import { textLinkLook } from "@maneman/ui/TextLink";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { classes } from "@maneman/ui/classes";
import { apiNow } from "@maneman/web-kit/clock";
import { indiaDate, shortMonth, todayInIndia } from "@maneman/web-kit/dates";
import { areaWhole, dotted, keptWhole } from "@maneman/web-kit/kept-whole";
import { errorText } from "@maneman/web-kit/refusal";
import { hasName } from "@rules/lib/person-name.ts";
import { PATCH_NAMES } from "@rules/config/patch-kinds.ts";
import { useState, type ReactNode } from "react";
import { clientsApi } from "../clients/index.ts";
import { leads as copy } from "../content/leads.ts";
import { OpsLink } from "../frame/Shell.tsx";
import { useAccess } from "../lib/access.ts";
import { calledOf } from "../lib/called.ts";
import { phoneWords } from "../lib/phone.ts";
import { staffName } from "../lib/who.ts";
import { clientPath } from "../route.ts";
import {
  broughtBy,
  dayNear,
  lastTold,
  lastWords,
  nextTold,
  sourceWords,
  STEP_TONES,
  stepWords,
  whyNext,
} from "./lead-words.ts";
import type { Lead } from "./leads-api.ts";
import styles from "./leads.module.css";

const calledFor = (lead: Lead): string => keptWhole(calledOf(lead.name, lead.mobile));

/**
 * As the table narrows, the city goes beneath the name and whoever has them beneath the follow-up; then where they came
 * from beneath the name and their patch beneath the step; then the last contact beneath the step.
 */
const CITY_AND_OWNER = "early";
const SOURCE_AND_PATCH = "first";
const LAST = "second";
/** A lost lead's own words go beneath why they are lost. */
const WORDS = "second";

function Who({ lead }: { lead: Lead }) {
  const number = hasName(lead.name) ? keptWhole(phoneWords(lead.mobile)) : null;
  return (
    <RowHead
      wraps
      meta={
        <>
          {number}
          {lead.city !== null && <CellDetail once={CITY_AND_OWNER}>{lead.city}</CellDetail>}
          <CellDetail once={SOURCE_AND_PATCH}>{broughtBy(lead)}</CellDetail>
        </>
      }
      mark={<Initials name={lead.name} small />}
    >
      <OpsLink className={textLinkLook({ compact: true })} to={clientPath(lead.id, "follow-up")}>
        {calledFor(lead)}
      </OpsLink>
    </RowHead>
  );
}

/** A value over a quieter line beneath it, where there is one. */
function Lines({ over, beneath }: { over: string; beneath: string | null }) {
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
  if (patch === null) return <span className={styles.quiet}>{copy.filters.patches.not_asked}</span>;
  return (
    <Lines
      over={PATCH_NAMES[patch.kind]}
      beneath={patch.ends_month === null ? null : copy.ends(shortMonth(patch.ends_month))}
    />
  );
}

/** Their patch on one line: "French lace, ends Jan 2027"; "Not asked" until they are. */
function patchWords({ patch }: Lead): string {
  if (patch === null) return copy.filters.patches.not_asked;
  const kind = PATCH_NAMES[patch.kind];
  return patch.ends_month === null ? kind : copy.kindEnds(kind, shortMonth(patch.ends_month));
}

function Step({ lead, today }: { lead: Lead; today: string }) {
  const { last } = lead;
  return (
    <>
      <Badge tone={STEP_TONES[lead.step]}>{stepWords(lead)}</Badge>
      {!lead.number_checked && <Badge tone="warning">{copy.numberUnchecked}</Badge>}
      {lead.same_as && <Badge tone="warning">{copy.sameAs}</Badge>}
      {lead.step === "trying" && lead.tries > 0 && <CellDetail>{copy.tries(lead.tries)}</CellDetail>}
      <CellDetail once={LAST}>
        {last === null ? copy.never : dotted(lastWords(last), lastTold(last.at, today))}
      </CellDetail>
      <CellDetail once={SOURCE_AND_PATCH} name={copy.columns.patch}>
        {patchWords(lead)}
      </CellDetail>
    </>
  );
}

function Last({ last, today }: Pick<Lead, "last"> & { today: string }) {
  if (last === null) return <span className={styles.quiet}>{copy.never}</span>;
  return <Lines over={lastWords(last)} beneath={lastTold(last.at, today)} />;
}

function Next({ lead, today }: { lead: Lead; today: string }) {
  const { next, owner } = lead;
  return (
    <>
      {next !== null && (
        <span className={next.late ? styles.late : undefined}>
          <Lines over={nextTold(next, today)} beneath={whyNext(lead)} />
        </span>
      )}
      {next === null && !lead.no_contact && <NoValue />}
      {lead.no_contact && <CellDetail>{copy.neverContact}</CellDetail>}
      <CellDetail once={CITY_AND_OWNER} name={copy.columns.owner}>
        {owner === null ? copy.page.owner.none : staffName(owner)}
      </CellDetail>
    </>
  );
}

/** The table of leads, whichever it lists: a head for each column, and one for its rows' button where there is one. */
function LeadTable(props: {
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
            <Step lead={lead} today={today} />
          </td>
          <td className={givesWay(LAST)}>
            <Last last={lead.last} today={today} />
          </td>
          <td className={styles.whole}>
            <Next lead={lead} today={today} />
          </td>
          <td className={givesWay(CITY_AND_OWNER)}>{lead.owner === null ? <NoValue /> : staffName(lead.owner)}</td>
          {mayLog && (
            <td className={ACTIONS}>
              <RowActions>
                <Button
                  icon={ACTION_ICONS.phoneOutgoing}
                  variant="outline"
                  size="small"
                  aria-label={copy.log.title(calledFor(lead))}
                  onClick={() => {
                    props.onLog(lead);
                  }}
                >
                  {copy.log.open}
                </Button>
              </RowActions>
            </td>
          )}
        </tr>
      ))}
    </LeadTable>
  );
}

/** Takes a loss back; why it could not be, beside it. */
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
      {failed !== null && <Refusal inline said={errorText(copy.lost.errors, { code: failed })} />}
      <Button
        icon={ACTION_ICONS.rotateCcw}
        variant="outline"
        size="small"
        busy={busy}
        aria-label={copy.lost.reopenLabel(calledFor(lead))}
        onClick={() => void reopen()}
      >
        {busy ? copy.lost.reopening : copy.lost.reopen}
      </Button>
    </>
  );
}

/** The day one lost is tried again, or that they asked us not to; null for one let go. */
export const againTold = ({ lost, no_contact: never }: Lead, today: string): string | null => {
  if (never) return copy.askedNot;
  return typeof lost?.try_on === "string" ? dayNear(lost.try_on, today) : null;
};

/** Why one is lost, in our words and theirs, the day, and when they are tried again. */
function WhyLost({ lead, lost, today }: { lead: Lead; lost: NonNullable<Lead["lost"]>; today: string }) {
  return (
    <>
      <td>
        {lost.label}
        {lost.objection !== null && <CellDetail once={WORDS}>{lost.objection}</CellDetail>}
      </td>
      <td className={classes(styles.words, givesWay(WORDS))}>{lost.objection ?? <NoValue />}</td>
      <td className={styles.whole}>{dayNear(indiaDate(lost.at), today)}</td>
      <td className={styles.whole}>{againTold(lead, today) ?? <NoValue />}</td>
    </>
  );
}

export function LostRows(props: { readonly leads: readonly Lead[]; readonly onReopened: () => void }) {
  const words = copy.columns;
  const today = todayInIndia(apiNow());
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
          {lead.lost !== null && <WhyLost lead={lead} lost={lead.lost} today={today} />}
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
  if (lead.lost !== null) return dayNear(indiaDate(lead.lost.at), today);
  return lead.next === null ? copy.filters.followUps.none : nextTold(lead.next, today);
}

export function PhoneRows({ leads }: { readonly leads: readonly Lead[] }) {
  const today = todayInIndia(apiNow());
  return (
    <ListRows label={copy.title} inPanel>
      {leads.map((lead) => {
        const late = lead.next?.late === true;
        return (
          <ListRow
            key={lead.id}
            mark={<Initials name={lead.name} small />}
            title={calledFor(lead)}
            meta={dotted(
              lead.lost?.label ?? stepWords(lead),
              lead.city,
              lead.no_contact ? keptWhole(copy.neverContact) : null,
              lead.number_checked ? null : keptWhole(copy.numberUnchecked),
              lead.same_as ? keptWhole(copy.sameAs) : null,
            )}
            end={<span className={styles.end}>{endOf(lead, today)}</span>}
            endTone={late ? "error" : "muted"}
            rule={late ? "error" : undefined}
            to={clientPath(lead.id, "follow-up")}
          />
        );
      })}
    </ListRows>
  );
}
