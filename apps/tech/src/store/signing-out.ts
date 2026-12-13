// A sign-out the phone has not finished: marked as it starts, and gone once the phone is wiped or somebody signs in.
// While the mark stands the app opens on the sign-in where there is no signal, whoever the phone still says it is. It
// names nobody, so it is kept as ./last-sync.ts is; storage a browser refuses leaves no mark.

const KEY = "mm-tech-signing-out";

export function signingOut(): void {
  try {
    localStorage.setItem(KEY, "yes");
  } catch {
    // Not marked: what the phone's own store says stands.
  }
}

/** The phone is wiped, or what is on it is the technician's who has signed in since. */
export function signedOut(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // A browser that refuses its storage kept no mark.
  }
}

export function isSigningOut(): boolean {
  try {
    return localStorage.getItem(KEY) !== null;
  } catch {
    return false;
  }
}
