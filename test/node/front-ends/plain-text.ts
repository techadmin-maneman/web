// What a drawn line says, its no-break spaces (packages/web-kit/kept-whole.ts) read as plain ones and the joiners in
// its codes left out: for a test of a line's words rather than of where it may break. In a list or a record, each line
// in it.

export function plain<T>(value: T): T {
  if (typeof value === "string") return value.replaceAll(" ", " ").replaceAll("\u2060", "") as T;
  if (Array.isArray(value)) return value.map((item: unknown) => plain(item)) as T;
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, plain(item)])) as T;
  }
  return value;
}
