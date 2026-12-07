// A tool's history, oldest first, on a thread of dots: bought, issued and received, in repair and back, checked, lost.

import { Timeline, type TimelineItem } from "@maneman/ui/Timeline";
import { indiaClock, indiaDate } from "@maneman/web-kit/dates";
import { plainDate } from "@maneman/web-kit/plain-date";
import { firstNameOf } from "@rules/lib/names.ts";
import { tools as copy } from "../content/tools.ts";
import styles from "./tools.module.css";
import type { ToolRecord } from "./tools-api.ts";

const words = copy.history;

type Event = ToolRecord["history"][number];

interface Said {
  readonly who: string;
  readonly text?: string | undefined;
  /** Still to be settled, while nothing has happened since. */
  readonly waits?: boolean;
}

/** A tool come to a place: bought into the first, received by the technician it was sent to, found, or moved. */
function heldSaid(event: Event, before: Event | undefined, order: string | null): Said {
  const place = event.place?.name ?? "";
  if (before === undefined) return { who: words.added, text: order === null ? place : words.at(place, order) };
  if (before.what === "in_transit" && event.place?.kind === "kit") return { who: words.receivedBy(firstNameOf(place)) };
  return { who: before.what === "missing" ? words.found : words.moved, text: place };
}

function saidOf(event: Event, before: Event | undefined, order: string | null): Said {
  const place = event.place?.name ?? "";
  const note = event.note ?? undefined;
  switch (event.what) {
    case "held":
      return heldSaid(event, before, order);
    case "in_transit":
      return event.template === null
        ? { who: words.sent, text: place }
        : { who: words.issued, text: words.at(place, event.template) };
    case "missing":
      return before?.what === "in_transit" ? { who: words.not_received, waits: true } : { who: words.lost, text: note };
    case "written_off":
      return { who: words.retired, text: note };
    case "in_repair":
      return { who: words.in_repair, text: note, waits: true };
    case "not_found":
      return { who: words.not_found, waits: true };
    default:
      return { who: event.what === "repaired" ? words.repaired : words.checked };
  }
}

export function ToolHistory({ record, order }: { readonly record: ToolRecord; readonly order: string | null }) {
  const last = record.history.length - 1;
  const items = record.history.map((event, at): TimelineItem => {
    const said = saidOf(event, record.history[at - 1], order);
    return {
      key: String(at),
      when: words.when(plainDate(indiaDate(event.at)), indiaClock(event.at)),
      who: said.who,
      text: said.text,
      tone: said.waits === true && at === last ? "waiting" : "ours",
    };
  });
  return <Timeline items={items} className={styles.history} />;
}
