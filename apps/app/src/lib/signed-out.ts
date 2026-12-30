// Whether this phone's client logged out, or saw their session end, and has
// not signed in since. Offline, the app cannot ask the API whether there is a
// session; a phone that knows it signed out opens on the login rather than
// on the error state, which is for a client who is still in. It
// records no one and nothing about them, only that the phone is signed out.
//
// Each press of Log out leaves a mark of its own beside the lasting one, which a session found over leaves: a log out
// whose answer was lost takes back its own, and never another window's (docs/decisions/0043-client-app.md).

const KEY = "mm-app-signed-out";

/** The storage, or null where the browser refuses it, as a private window may. */
function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** Every mark on the phone, by its name. */
function marks(): string[] {
  try {
    const kept = storage();
    const names = Array.from({ length: kept?.length ?? 0 }, (_, at) => kept?.key(at) ?? "");
    return names.filter((name) => name === KEY || name.startsWith(`${KEY}:`));
  } catch {
    return [];
  }
}

function leaveMark(mark: string): void {
  try {
    storage()?.setItem(mark, "1");
  } catch {
    // A phone that cannot remember it shows the error state offline, as before.
  }
}

/** The session is over: only somebody signing in takes this mark off. */
export const rememberSignedOut = (): void => {
  leaveMark(KEY);
};

/** Log out is pressed: the mark of this press alone, by its name. */
export function rememberLogOut(): string {
  const mark = `${KEY}:${crypto.getRandomValues(new Uint32Array(2)).join("-")}`;
  leaveMark(mark);
  return mark;
}

/** Takes off the marks named, or, as somebody signs in, every one. */
export function forgetSignedOut(named: readonly string[] = marks()): void {
  try {
    for (const mark of named) storage()?.removeItem(mark);
  } catch {
    // Nothing was remembered.
  }
}

export const signedOutHere = (): boolean => marks().length > 0;
