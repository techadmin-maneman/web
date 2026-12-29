const MOST = 40;

/** A note or an alert by its first words, to name it in a message: whole but for its full stop where it is short, else cut between words. */
export function firstWords(body: string): string {
  const line = body.trim().replace(/\s+/g, " ");
  if (line.length <= MOST) return line.replace(/\.+$/, "");
  const cut = line.slice(0, MOST + 1);
  const end = cut.lastIndexOf(" ");
  return `${cut.slice(0, end > 0 ? end : MOST)}…`;
}
