// The client two records were just merged into, whose page says so once as it opens: the page merged from may be the
// other record's, which goes.

let into: string | null = null;

export function rememberMerged(clientId: string): void {
  into = clientId;
}

export const justMergedInto = (clientId: string): boolean => into === clientId;

export function forgetMerged(): void {
  into = null;
}
