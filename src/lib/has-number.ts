/**
 * Whether a stored number is one to send to, not a gone one (goneNumberSql, mobile.ts). A file of its own: with the rest
 * of mobile.ts behind it, the console's first load grows by 3 KB.
 */
export const hasNumber = (stored: string): boolean => stored.startsWith("+");
