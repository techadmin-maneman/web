// A technician's head and figures on their page (./TechnicianScreen.tsx): their name with where they stand today, their
// number, city, home area, grade, fitting and hours beneath; Call, Open on the board and Edit details at its right; and
// beneath it, their visits to come, their jobs over the roster's period, how often they were on time, and how many items
// their kit is short of for the visits already allotted to them.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { buttonLook, ButtonLink } from "@maneman/ui/Button";
import { DrawerButton } from "@maneman/ui/DrawerButton";
import { StatTile, StatTiles } from "@maneman/ui/StatTile";
import { useLoad } from "@maneman/ui/useLoad";
import { apiNow } from "@maneman/web-kit/clock";
import { inTraining } from "@rules/policy/training.ts";
import { longDate, todayInIndia } from "@maneman/web-kit/dates";
import { useCallback, useMemo, type ReactNode } from "react";
import { api, type Technician, type TechnicianSummary } from "../api.ts";
import { technicians } from "../content.ts";
import { stock } from "../content/stock.ts";
import { PageActions, useRecordHead, useRecordTitle, type RecordHead } from "../frame/PageHead.tsx";
import { OpsLink } from "../frame/Shell.tsx";
import { dispatchPath, technicianPath } from "../route.ts";
import { useGrades, useKitShortfalls } from "./roster-status.tsx";
import { phoneWords } from "../lib/phone.ts";
import { weekLines } from "./TechnicianHours.tsx";
import { techniciansApi } from "./technicians-api.ts";
import { NoValue } from "@maneman/ui/NoValue";
import { plainDay } from "@maneman/web-kit/plain-date";

const copy = technicians.head;
const figures = technicians.figures;

const DAY_MS = 86_400_000;

/** Working, on leave today, or switched off. */
function standingOf(active: Technician | null): RecordHead["badges"][number] {
  if (active === null) return { words: copy.off, tone: "neutral" };
  const today = todayInIndia(apiNow());
  const away = active.leave.some((leave) => leave.from <= today && today <= leave.to);
  return away ? { words: copy.onLeave, tone: "attention" } : { words: copy.working, tone: "done" };
}

/** Where their day starts, by its area: the address up to their city, "Sector 45", or all of it without the city. */
function homeArea(label: string, city: string | null): string {
  const parts = label.split(", ");
  const at = city === null ? -1 : parts.indexOf(city);
  return at > 0 ? parts.slice(0, at).join(", ") : label;
}

/** Their grade's fact: its name, "No grade", or nothing where pay is not the person's to see. */
function gradeFact(grade: string | null | undefined): string[] {
  if (grade === undefined) return [];
  return [grade === null ? technicians.noGrade : copy.grade(grade)];
}

function headOf(summary: TechnicianSummary, active: Technician | null, grade: string | null | undefined): RecordHead {
  return {
    badges: [
      standingOf(active),
      // In training, no visits of any kind, through the day it ends (ADR 0278).
      ...(summary.training_end_date === null || !inTraining(summary.training_end_date, todayInIndia(apiNow()))
        ? []
        : [{ words: copy.inTraining(plainDay(summary.training_end_date)), tone: "attention" as const }]),
    ],
    facts: [
      ...(summary.mobile === null ? [] : [phoneWords(summary.mobile)]),
      ...(summary.city === null ? [] : [summary.city]),
      ...(active?.home === null || active?.home === undefined
        ? []
        : [copy.home(homeArea(active.home.label, summary.city))]),
      ...gradeFact(grade),
      summary.fits_trained ? copy.trained : copy.notTrained,
      ...(summary.start_date === null ? [] : [copy.started(longDate(summary.start_date))]),
      ...(active === null ? [] : weekLines(active.hours)),
    ],
  };
}

/**
 * The technician's name, standing and facts as the page's head, their grade where the person may read pay, with Call,
 * Open on the board and Edit details at its right.
 */
export function TechnicianHead(props: {
  readonly summary: TechnicianSummary;
  /** The technician with their leave and hours while they are active; null once switched off. */
  readonly active: Technician | null;
  /** The details' rows, switching off and deleting, in the drawer Edit details opens. */
  readonly details: (close: () => void) => ReactNode;
}) {
  const { summary, active } = props;
  const grade = useGrades()?.get(summary.id);
  useRecordTitle(summary.name);
  useRecordHead(useMemo(() => headOf(summary, active, grade), [summary, active, grade]));
  return (
    <PageActions>
      {summary.mobile !== null && (
        <ButtonLink variant="outline" size="small" href={`tel:${summary.mobile}`} icon={ACTION_ICONS.phone}>
          {copy.call}
        </ButtonLink>
      )}
      {/* Their record in Frappe HR, where HR is on and they are linked to an employee. */}
      {typeof active?.frappe_url === "string" && (
        <ButtonLink
          variant="outline"
          size="small"
          href={active.frappe_url}
          target="_blank"
          rel="noopener noreferrer"
          icon={ACTION_ICONS.externalLink}
        >
          {copy.frappe}
        </ButtonLink>
      )}
      {/* The board lists only those taking visits. */}
      {active !== null && (
        <OpsLink
          className={buttonLook({ variant: "outline", size: "small", iconOnly: true })}
          icon={ACTION_ICONS.arrowUpRight}
          to={dispatchPath({ find: summary.name })}
        >
          {technicians.week.open}
        </OpsLink>
      )}
      <DrawerButton icon={ACTION_ICONS.pencil} label={copy.edit} title={summary.name}>
        {props.details}
      </DrawerButton>
    </PageActions>
  );
}

/** How many items in their kit are below zero, from the stock read; null until it has been. */
export function useBelowZero(technicianId: string): number | null {
  const [loaded] = useLoad(api.stock);
  if (loaded.state !== "loaded") return null;
  return loaded.value.holdings.filter((each) => each.place_id === technicianId && each.quantity < 0).length;
}

/** How many items their kit is short of for the visits allotted to them, opening the Kit tab; none without stock. */
function KitShortTile({ technicianId }: { technicianId: string }) {
  const shortfalls = useKitShortfalls();
  if (shortfalls.state === "unasked") return null;
  if (shortfalls.state === "failed") {
    return <StatTile label={figures.kitShort} value={<NoValue />} note={stock.figures.unreadKits} />;
  }
  const items = shortfalls.state === "loaded" ? (shortfalls.byTechnician.get(technicianId)?.length ?? 0) : null;
  return (
    <StatTile
      label={figures.kitShort}
      value={items === null ? null : figures.items(items)}
      tone={items !== null && items > 0 ? "warning" : "plain"}
      to={technicianPath(technicianId, "kit")}
    />
  );
}

/** Their visits to come, jobs over the roster's period, how often on time, and what their kit is short of. */
export function TechnicianFigures({ summary }: { summary: TechnicianSummary }) {
  const read = useCallback(() => techniciansApi.technicianWork(null), []);
  const [loaded] = useLoad(read);
  const work =
    loaded.state === "loaded" ? loaded.value.technicians.find((each) => each.technician_id === summary.id) : undefined;
  const days =
    loaded.state === "loaded"
      ? Math.round((Date.parse(loaded.value.to) - Date.parse(loaded.value.from)) / DAY_MS)
      : null;
  return (
    <StatTiles>
      <StatTile label={figures.toCome} value={summary.visits_to_come} />
      {work !== undefined && days !== null && (
        <StatTile label={figures.jobs(days)} value={figures.jobCount(work.jobs)} />
      )}
      {work !== undefined && work.jobs > 0 && (
        <StatTile label={figures.onTime} value={technicians.work.onTime(work.on_time_jobs, work.jobs)} />
      )}
      <KitShortTile technicianId={summary.id} />
    </StatTiles>
  );
}
