/** A country by its name, as the redesign writes it: "India" for IN; the code where the browser names none. */
export function countryName(code: string): string {
  try {
    return new Intl.DisplayNames(["en-IN"], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}
