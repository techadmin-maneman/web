// A length of time, in minutes, as a surface says it. It imports nothing, so a build script in plain Node can use it.

const counted = (n: number, one: string): string => `${String(n)} ${one}${n === 1 ? "" : "s"}`;

/**
 * A length as a sentence says it, on the site and in the customer app: under two hours in minutes, "60 minutes",
 * "90 minutes"; from two hours, "2 hours", "2 hours 15 minutes".
 */
export function lengthWords(minutes: number): string {
  if (minutes < 120) return counted(minutes, "minute");
  const hours = counted(Math.floor(minutes / 60), "hour");
  const rest = minutes % 60;
  return rest === 0 ? hours : `${hours} ${counted(rest, "minute")}`;
}

/** A length as the console and the technician app say it, to the whole minute: "45 min", "1 h", "1 h 30 min". */
export function lengthShort(minutes: number): string {
  const whole = Math.round(minutes);
  const [hours, rest] = [Math.floor(whole / 60), whole % 60];
  if (hours === 0) return `${String(rest)} min`;
  const said = `${hours.toLocaleString("en-IN")} h`;
  return rest === 0 ? said : `${said} ${String(rest)} min`;
}
