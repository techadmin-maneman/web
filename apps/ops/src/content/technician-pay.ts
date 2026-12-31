// The Technician pay page's words (Finance; docs/decisions/0122-technician-pay-per-visit.md). The page imports them
// itself, so they stay out of the console's first load.

import { fullMonth } from "@maneman/web-kit/dates";
import { changed, FAILED, NOT_PERMITTED, OFFLINE, UNCONFIRMED } from "./common.ts";
import { dotted, keptWhole } from "@maneman/web-kit/kept-whole";
import { dayTime } from "@maneman/web-kit/plain-date";

export const technicianPay = {
  /** The rate refused, with the most a visit may pay. */
  amountUpTo: (most: string) => keptWhole(`Enter whole rupees, up to ${most} a visit.`),
  kinds: {
    consultation: "Demo",
    one_visit: "Demo and fit",
    first_fit: "First fit",
    service: "Service visit",
    replacement: "Replacement",
    no_show: "No-show",
  },
  rates: {
    title: "Rates per visit",
    city: "City",
    everyCity: "Every city",
    addGrade: "Add a grade",
    none: "No grades yet.",
    grade: "Grade",
    technicians: "Technicians",
    /** A row's name, read as what pressing it does. */
    open: (grade: string) => keptWhole(`Open ${grade}`),
    /** A city's cell with no rate of its own: every city's stands in. */
    inherited: (amount: string) => keptWhole(`${amount} (every city)`),
    later: (amount: string, date: string) => keptWhole(`${amount} from ${date}`),
    laterNone: (date: string) => keptWhole(`None from ${date}`),
    /** Every rate a grade was given, in its record beneath the rates now. */
    history: {
      title: "Every rate set",
      from: "From",
      kind: "Visit",
      amount: "Rate",
      everyCity: "Every city",
      none: "None",
    },
    inUse: "A technician or a rate still uses it.",
  },
  technicians: {
    find: "Find a technician",
    title: "Technicians",
    none: "No technicians.",
    name: "Technician",
    city: "City",
    grade: "Grade",
    noCity: "No city",
    /** A technician with no grade is paid nothing for their visits until they have one. */
    noGrade: "No grade, not paid",
    /** A row's name, read as what pressing it does. */
    open: (name: string) => keptWhole(`Open ${name}`),
  },
  /** A technician's grade from a day, and the grades they were given before. */
  grading: {
    grade: "Grade",
    from: "Starts",
    none: "No grade",
    notPaid: "No grade, not paid",
    later: (grade: string, date: string) => keptWhole(`${grade} from ${date}`),
    fromToday: "A grade starts today or later.",
    /** The grade every technician held before grades had a start day. */
    always: "From the start",
    history: {
      title: "Grades",
      from: "From",
      setBy: "Set",
    },
  },
  form: {
    addTitle: "Add a grade",
    name: "Name",
    /** The heading over a grade's rates in its record: "Rates in Delhi", "Rates in every city". */
    ratesIn: (city: string | null) => keptWhole(city === null ? "Rates in every city" : `Rates in ${city}`),
    from: "Starts",
    add: "Add",
  },
  /** The month's pay at the rates per visit, with its CSV. */
  statement: {
    title: "Pay for the month",
    month: "Month",
    monthName: (month: string) => fullMonth(month),
    none: "No visits closed that month.",
    download: "Download CSV",
    fileName: (month: string) => `technician-pay-${month}.csv`,
    /** The CSV's columns, a line each by city and rate, as payroll reads them. */
    columns: ["Technician", "City", "Visit", "Visits", "Rate", "Amount"],
    noCity: "No city",
    /** Beside the page's title: the month shown, and whether it is still running. */
    monthHead: (month: string, current: boolean) =>
      keptWhole(current ? `${fullMonth(month)}, so far` : fullMonth(month)),
    /** The table's columns, a row each technician, as the redesign draws them. */
    technician: "Technician",
    grade: "Grade",
    amount: "Amount",
    kindHeads: {
      consultation: "Demos",
      one_visit: "Demos and fits",
      first_fit: "First fits",
      service: "Service visits",
      replacement: "Replacements",
      no_show: "No-shows",
    },
    /** Beside an amount, where a visit had no rate: the amount leaves it out. */
    unpriced: "Rate missing",
    /** A technician's name opens their lines, by city and rate, as the CSV has them. */
    openLabel: (name: string) => keptWhole(`Open ${name}’s pay by visit`),
    lineColumns: ["City", "Visit", "Visits", "Rate", "Amount"],
    noRate: "No rate",
    totalOf: (count: number) => keptWhole(`${String(count)} ${count === 1 ? "technician" : "technicians"}`),
    /** Above the month: those with no grade, whose visits are not paid. */
    ungraded: (names: readonly string[]) =>
      names.length === 1
        ? `${names[0] ?? ""} has no pay grade and isn’t paid.`
        : `${String(names.length)} technicians have no pay grade and aren’t paid.`,
    setGrades: "Set pay grades",
    /** The month's visit and holiday pay sent to Frappe HR's payroll (docs/hr/frappe-hr-design.md). */
    payroll: {
      send: "Send to payroll",
      /** Asked before a month is sent, with who it pays and how much. */
      ask: (month: string) => keptWhole(`Send ${month} pay to payroll?`),
      covers: (people: number, total: string) =>
        dotted(`${String(people)} ${people === 1 ? "person" : "people"}`, total),
      /** The parts of that sum the month's table does not show; null where it holds neither. */
      includes: (holidayPay: string | null, expenses: string | null) => {
        const parts = [
          ...(holidayPay === null ? [] : [`${holidayPay} holiday pay`]),
          ...(expenses === null ? [] : [`${expenses} expenses`]),
        ];
        return parts.length === 0 ? null : keptWhole(`Includes ${parts.join(" and ")}.`);
      },
      unread: (people: number) =>
        keptWhole(`Payroll couldn’t read ${String(people)} ${people === 1 ? "person" : "people"}.`),
      expensesUnread: "Payroll couldn’t read the expenses.",
      sendMonth: (month: string) => keptWhole(`Send ${month} pay`),
      /** The toast once a send has gone through. */
      sentNow: "Sent to payroll.",
      /** When it went, and who sent it; `by` is null for the monthly run. */
      sent: (at: string, by: string | null) =>
        keptWhole(`Sent to payroll ${dayTime(at)}${by === null ? "" : `, by ${by}`}.`),
      withoutRate: (names: readonly string[]) => keptWhole(`Visits with no rate not sent: ${names.join(", ")}.`),
      notInFrappe: (names: readonly string[]) => keptWhole(`Not sent, not in payroll: ${names.join(", ")}.`),
      refused: (count: number) =>
        keptWhole(`Payroll refused ${String(count)} ${count === 1 ? "person" : "people"}. Send again.`),
    },
  },
  done: { saved: "Saved.", deleted: "Grade deleted." },
  errors: {
    name: "Up to 40 letters or digits.",
    taken: "A grade has that name.",
    in_use: "A technician or a rate still uses it.",
    from: "A rate starts today or later.",
    city: "Choose one of our cities.",
    amount: "Enter whole rupees.",
    not_found: changed("Already gone."),
    not_permitted: NOT_PERMITTED,
    in_progress: "Already sending. Try again in a minute.",
    pay_changed: "The figures have changed. Check them again.",
    pay_unread: "Payroll couldn’t read everyone. Check the figures again.",
    hr_off: "Payroll isn’t connected here.",
    offline: OFFLINE,
    unconfirmed: UNCONFIRMED,
    unknown: FAILED,
  },
};
