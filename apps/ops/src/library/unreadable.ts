/** A file whose text can't be read, and why: a password locks it, it is damaged, or it is none of the three sorts. */
export class Unreadable extends Error {
  readonly why: "locked" | "damaged" | "other";

  constructor(why: Unreadable["why"]) {
    super(`the file can't be read: ${why}`);
    this.why = why;
  }
}
