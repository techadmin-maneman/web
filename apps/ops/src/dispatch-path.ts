// The dispatch board's address: what a link asks it to open on, and what the address asks of it.

/**
 * What a link to the dispatch board asks it to open on: the week from a day, a city, a search narrowing its rows,
 * and a visit whose drawer opens. Null, or an empty search, for this week, every city, every row and no drawer.
 */
interface DispatchAsked {
  readonly from: string | null;
  readonly city: string | null;
  readonly find: string;
  readonly visit: string | null;
  /** The day along the hours, or the week of cards; null where the address names neither. */
  readonly view: "day" | "week" | null;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The dispatch board opened as asked; whatever is left out is the board's own first view of it. */
export function dispatchPath(asked: Partial<DispatchAsked>): string {
  const query = new URLSearchParams();
  const parts = [
    ["from", asked.from],
    ["city", asked.city],
    ["find", asked.find],
    ["visit", asked.visit],
  ] as const;
  for (const [name, value] of parts) {
    if (value !== undefined && value !== null && value !== "") query.set(name, value);
  }
  const search = query.toString();
  return search === "" ? "/dispatch" : `/dispatch?${search}`;
}

/** The query's value, where it is there and has the form asked for. */
function valueOf(query: URLSearchParams, name: string, form: RegExp): string | null {
  const value = query.get(name);
  return value !== null && form.test(value) ? value : null;
}

/** What the address's query asks the dispatch board for: "?from=2026-10-12&city=Gurgaon&find=Imran&visit=…". */
export function dispatchAsked(search: string): DispatchAsked {
  const query = new URLSearchParams(search);
  const city = query.get("city")?.trim() ?? "";
  return {
    from: valueOf(query, "from", ISO_DATE),
    city: city === "" ? null : city,
    find: query.get("find") ?? "",
    visit: valueOf(query, "visit", UUID),
    view: query.get("view") === "day" || query.get("view") === "week" ? (query.get("view") as "day" | "week") : null,
  };
}
