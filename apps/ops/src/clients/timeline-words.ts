// How each line of a person's Timeline reads (./Timeline.tsx): what happened and whose it was, a line or two on it, the
// record it opens, and its mark. The API answers facts (src/domain/timeline/lines.ts); every word is here.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import type { TimelineLine as Drawn } from "@maneman/ui/TimelineDays";
import { addDays, clockOf, indiaDate } from "@maneman/web-kit/dates";
import { dotted, keptWhole } from "@maneman/web-kit/kept-whole";
import { rupees } from "@maneman/web-kit/money";
import { plainDay } from "@maneman/web-kit/plain-date";
import { firstNameOf } from "@rules/lib/names.ts";
import { channelNamed } from "@rules/policy/channels.ts";
import type { components } from "../api-schema.ts";
import { clients, shell, tasks } from "../content.ts";
import { customOrders } from "../content/custom-orders.ts";
import { leads } from "../content/leads.ts";
import { timeline as copy } from "../content/timeline.ts";
import { tryOnChosen } from "../content/try-ons.ts";
import { messageKindName } from "../lib/message-kind.ts";
import { taskTabOf } from "../lib/task-links.ts";
import { staffName } from "../lib/who.ts";
import { clientPath, type ClientTab } from "../route.ts";

export type Line = components["schemas"]["TimelineLine"];
export type Of<Kind extends Line["kind"]> = Extract<Line, { kind: Kind }>;

/** Whose page it is and when it is read, which the lines' words turn on. */
export interface About {
  readonly clientId: string;
  /** What they are called all over the page. */
  readonly name: string;
  readonly isLead: boolean;
  readonly today: string;
  /** Every line there is, newest first. */
  readonly lines: readonly Line[];
}

/** What a line's kind adds to its time and whose it was. */
interface Said {
  readonly icon: string;
  readonly what: string;
  readonly text?: string | null;
  /** The tab that holds its record, or another page's path; null for one with no page of its own. */
  readonly opens: ClientTab | `/${string}` | null;
  /** It finished something, so its mark is green. */
  readonly done?: boolean;
  /** Beside it, in place of whose it was. */
  readonly beside?: string;
}

/** "Sat 25 Sep", with its year where that is not this one. */
const dayOf = (day: string): string => keptWhole(plainDay(day));

/** A day's heading: "Today", "Yesterday", or the day. */
export function headingOf(day: string, today: string): string {
  if (day === today) return copy.days.today;
  return day === addDays(today, -1) ? copy.days.yesterday : dayOf(day);
}

const timeOf = (instant: string): string => keptWhole(clockOf(instant));
export const momentOf = (instant: string): string => `${dayOf(indiaDate(instant))}, ${timeOf(instant)}`;

/** A moment near today by its name: "today, 11:00 am". */
function nearOf(instant: string, today: string): string {
  const day = indiaDate(instant);
  const near = [
    [today, copy.inLine.today],
    [addDays(today, 1), copy.inLine.tomorrow],
    [addDays(today, -1), copy.inLine.yesterday],
  ].find(([named]) => named === day);
  return near === undefined ? momentOf(instant) : `${near[1] ?? ""}, ${timeOf(instant)}`;
}

function stageSaid(line: Of<"stage">): Said {
  if (line.event === "reached_us")
    return {
      icon: ACTION_ICONS.logIn,
      what: leads.page.reached[line.source ?? "form"],
      beside: dotted(line.channel === null ? null : channelNamed(line.channel), line.campaign),
      opens: "referrals",
      done: true,
    };
  const icon = ACTION_ICONS.flag;
  if (line.event === "tagged" || line.event === "untagged")
    return { icon: ACTION_ICONS.tag, what: copy.stages[line.event](line.campaign), opens: "referrals" };
  if (line.event === "fitted") return { icon, what: copy.stages.fitted, opens: "visits", done: true };
  const what = line.event === "lost" ? copy.stages.lost(line.reason) : copy.stages.reopened;
  return { icon, what, text: line.text, opens: "referrals" };
}

/** How a task left, in Done's words (../tasks/DoneTasks.tsx): "Call logged", "Closed by hand: Wrong number". */
const howWords = (how: NonNullable<Of<"task">["how"]>, reason: string | null): string =>
  how === "closed" && reason !== null ? tasks.done.closed(reason) : tasks.done.hows[how];

function taskSaid(line: Of<"task">, { lines }: About): Said {
  const what = line.text ?? tasks.groups[line.group];
  const icon = ACTION_ICONS.squareCheck;
  // One closed has left the Tasks page: it opens the tab it was about, unless that is this one.
  const tab = taskTabOf(line.group);
  const closed = tab === "timeline" ? null : tab;
  if (line.event === "closed") {
    const opened = copy.task.openedAt(momentOf(line.opened_at));
    // How it left, beside who cleared it: the system where an exit says nobody did; neither for one that left before.
    const how = line.how === null ? null : howWords(line.how, line.reason);
    return {
      ...{ icon, what: copy.task.closed(what), opens: closed, done: true },
      ...(how !== null && line.by.side === "nobody" && { beside: shell.serviceToken }),
      text: dotted(how, opened),
    };
  }
  const span = line.id.replace(/^opened /, "");
  const isOpen = !lines.some((each) => each.kind === "task" && each.id === `closed ${span}`);
  return { icon, what: copy.task.opened(what), opens: isOpen ? "/tasks" : closed };
}

function visitSaid(line: Of<"visit">): Said {
  const visit = { icon: ACTION_ICONS.calendar, opens: "visits" as const };
  const type = clients.visits.types[line.type];
  const when = momentOf(line.start);
  switch (line.event) {
    case "booked":
      return { ...visit, what: copy.visit.booked(type, when), text: line.text };
    case "moved":
      return {
        ...{ ...visit, what: copy.visit.moved(type, when) },
        text: line.was_start === null ? null : copy.visit.was(momentOf(line.was_start)),
      };
    case "cancelled":
      return { ...visit, what: copy.visit.cancelled(type), text: dotted(copy.visit.was(when), line.text) };
    case "done":
    case "partial":
    case "not_home":
    case "ended":
      return { ...visit, what: copy.visit[line.event](type), text: line.text, done: line.event === "done" };
  }
}

function paymentSaid(line: Of<"payment">): Said {
  const payment = { icon: ACTION_ICONS.indianRupee, opens: "payments" as const };
  const amount = rupees(line.amount);
  const order = line.order === null ? null : customOrders.number(line.order);
  if (line.event === "refunded") {
    const why = line.order_refunded === null ? line.text : customOrders.reasons[line.order_refunded];
    return { ...payment, what: copy.payment.refunded(amount), text: dotted(order, why) };
  }
  const visit = line.visit_type === null ? null : clients.visits.types[line.visit_type];
  const method = line.method === null ? null : (copy.payment.methods[line.method] ?? line.method);
  return {
    ...{ ...payment, what: copy.payment.paid(amount, method), done: true },
    text: dotted(line.late_fee ? clients.payments.lateFee : (order ?? visit), line.reference),
  };
}

/** The call in a line or two; one that asked us to stop, in our own words. */
export const noteOf = ({ result, text }: Of<"call">): string | null =>
  result === "asked_not_to_be_called" ? copy.call.stopped : text;

/** What they were told is so and is not: a task a stop does not clear, as they wait for what they were told. */
const TOLD: ReadonlySet<string> = new Set(["told_booked", "told_moved"]);

/** The same of a call they made to us. One that left Care any other task has stopped nothing: that is theirs to ask about. */
export const noteToUs = ({ result, text, passed, led_to }: Of<"call_to_us">): string =>
  result === "asked_not_to_be_called" && led_to.every(({ group }) => TOLD.has(group))
    ? copy.call.stopped
    : copy.callToUs.note(text, passed);

/** Given; withdrawn, where they had given it before; or never given. */
function consentState(
  { granted, purpose, at }: Of<"consent">,
  lines: readonly Line[],
): "given" | "withdrawn" | "not_given" {
  if (granted) return "given";
  const before = lines.find((each) => each.kind === "consent" && each.purpose === purpose && each.at < at);
  return before?.kind === "consent" && before.granted ? "withdrawn" : "not_given";
}

function saidOf(line: Line, about: About): Said {
  const followUp = about.isLead ? "follow-up" : null;
  switch (line.kind) {
    case "contact": {
      const what = copy.contact(leads.log.ways[line.way], leads.log.after[line.outcome]);
      return { icon: ACTION_ICONS.phoneOutgoing, what, text: line.text, opens: followUp };
    }
    case "call": {
      const said = { what: copy.call.what(line.result, line.seconds), text: noteOf(line), beside: line.flow };
      return { icon: ACTION_ICONS.phoneOutgoing, ...said, opens: null };
    }
    case "call_to_us": {
      const said = { what: copy.callToUs.what(line), text: noteToUs(line) };
      const beside = line.new_lead ? { beside: copy.callToUs.newLead } : {};
      return { icon: ACTION_ICONS.phoneIncoming, ...said, ...beside, opens: null };
    }
    case "call_ask": {
      const said = { what: copy.callAsk[line.outcome], text: copy.call.step(line.flow, line.nth) };
      return { icon: ACTION_ICONS.phoneOutgoing, ...said, opens: null };
    }
    case "message": {
      const said = {
        what: copy.message(line.called ?? messageKindName(line.message)),
        text: line.text,
        beside: line.flow,
      };
      return { icon: ACTION_ICONS.send, ...said, opens: "messages" };
    }
    case "follow_up": {
      const due = line.due === null ? null : nearOf(line.due, about.today);
      return { icon: ACTION_ICONS.alarmClock, what: copy.followUp(due), opens: followUp };
    }
    case "stage":
      return stageSaid(line);
    case "chat": {
      const what = copy.chat(line.on, line.messages);
      return { icon: ACTION_ICONS.messageCircle, what, text: line.text, opens: "messages" };
    }
    case "task":
      return taskSaid(line, about);
    case "visit":
      return visitSaid(line);
    case "payment":
      return paymentSaid(line);
    case "order":
      return {
        ...{ icon: ACTION_ICONS.package, what: copy.order[line.event], opens: "pieces" },
        text: dotted(customOrders.number(line.number), copy.order.what(line.product, line.length_in, line.width_in)),
      };
    case "try_on":
      return {
        ...{ icon: ACTION_ICONS.image, what: copy.tryOn, opens: "photos" },
        text: tryOnChosen(line.stage, line.colour),
      };
    case "consent":
      return {
        ...{ icon: ACTION_ICONS.fileCheck, opens: "consents" },
        what: copy.consent[consentState(line, about.lines)](clients.consents.purposes[line.purpose]),
        text: line.source === null ? null : clients.consents.sources[line.source],
      };
    case "note":
      return {
        ...{ icon: ACTION_ICONS.stickyNote, text: line.text },
        ...{ what: line.in_chat ? leads.page.noted : copy.note, opens: line.in_chat ? "messages" : null },
      };
  }
}

/** What they are called where a word is enough: their first name, where we have one. */
export const shortOf = (called: string): string => (/\p{L}/u.test(called) ? firstNameOf(called) : called);

/** The client by their first name, staff and technicians by theirs, our assistant; nothing for what nobody we can name did. */
function byOf({ side, name }: Line["by"], called: string): string | undefined {
  if (side === "client") return shortOf(called);
  if (side === "assistant") return shell.assistant;
  if (name === null) return undefined;
  return side === "staff" ? staffName(name) : name;
}

const pathOf = (opens: Said["opens"], clientId: string): string | undefined => {
  if (opens === null) return undefined;
  return opens.startsWith("/") ? opens : clientPath(clientId, opens as ClientTab);
};

export function drawnOf(line: Line, about: About): Drawn {
  const { icon, what, text, opens, done = false, beside } = saidOf(line, about);
  const ours = line.by.side === "client" ? "theirs" : "ours";
  const by = beside ?? byOf(line.by, about.name);
  return {
    ...{ key: `${line.kind} ${line.id}`, icon, what, time: timeOf(line.at), tone: done ? "done" : ours },
    ...{ to: pathOf(opens, about.clientId), by: by === "" ? undefined : by },
    text: text === null || text === "" ? undefined : text,
  };
}
