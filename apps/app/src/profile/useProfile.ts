// The profile's own answer (/api/profile), read again every five minutes while a page of the profile is open and as
// soon as it comes back into view. The profile's list and each of its pages read it.

import { useLiveLoad } from "@maneman/ui/useLoad";
import { api, pressedBy, type Profile } from "../api.ts";

/** How often the profile is read again while it is open. */
const PROFILE_FRESH_MS = 5 * 60_000;

export const useProfile = () => useLiveLoad(api.profile, PROFILE_FRESH_MS);

/**
 * What stands after a write whose answer may be lost: the profile read and `drawn` as it comes; null where nobody
 * answers, or the page is no longer theirs who asked.
 */
export async function readAndDraw(drawn: (now: Profile) => void): Promise<Profile | null> {
  const isTheirs = pressedBy();
  const now = await api.profile();
  if (!now.ok || !isTheirs()) return null;
  drawn(now.body);
  return now.body;
}
