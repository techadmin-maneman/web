// Whether this phone's client logged out, or saw their session end, and has not signed in since: the one mark every
// window of the app goes by (docs/decisions/0043-client-app.md). A marked phone opens on the login and asks for no Home;
// only a sign in that has succeeded takes the mark off, the one it was begun on. It records no one and nothing about them.
//
// One entry, which holds one of three: "1", signed out; "owed:…", signed out, and the API has still to hear of it; or
// "in:…", somebody signed in since. The two last have a value of their own each time, so a window that slept through a
// sign out and the next person's sign in can tell that the entry is another.

const KEY = "mm-app-signed-out";

/** The entry, for as long as the page is open, where the phone will not keep it. */
let unkept: string | undefined;

export function phoneEntry(): string | null {
  if (unkept !== undefined) return unkept;
  try {
    return window.localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

function write(entry: string): void {
  try {
    window.localStorage.setItem(KEY, entry);
    unkept = undefined;
  } catch {
    unkept = entry;
    try {
      // The one from before it would be read as the app is opened again.
      window.localStorage.removeItem(KEY);
    } catch {
      // A phone that keeps nothing has none.
    }
  }
}

const withItsOwnValue = (what: "owed" | "in") => `${what}:${crypto.getRandomValues(new Uint32Array(2)).join("-")}`;

/** The session is over, and the API knows it. */
export const rememberSignedOut = (): void => {
  write("1");
};
/** They are signed out here, and the API has still to hear of it. A new mark each time, so a code can tell a later one. */
export const rememberOwed = (): void => {
  write(withItsOwnValue("owed"));
};
/** Somebody has signed in: the one thing that takes the mark off. */
export const rememberSignedIn = (): void => {
  write(withItsOwnValue("in"));
};

export const isLogOutOwed = (): boolean => phoneEntry()?.startsWith("owed:") === true;

export function signedOutHere(): boolean {
  const entry = phoneEntry();
  return entry !== null && !entry.startsWith("in:");
}
