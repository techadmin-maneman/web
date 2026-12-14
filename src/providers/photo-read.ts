// A photograph someone sent us, read from wherever its provider keeps it (docs/decisions/0410-photos-in-the-chat.md):
// no key of ours goes with the call, and an address that sends us on is followed over https alone, to the hosts its
// provider keeps them on where it names them.

import { cappedBody } from "../lib/capped-body.ts";
import { CLIENT_PHOTO_BYTES } from "../policy/chat-photos.ts";
import type { PhotoRead } from "./messaging/index.ts";
import { vendorFetch, VendorUnreachable, type VendorFetchDependencies } from "./vendor-fetch.ts";

const TIMEOUT_MS = 20_000;

/** The most times a photograph's address may send us on to another. */
const MOST_REDIRECTS = 3;

/** Who gave the address, and the hosts each hop must be one of; any, where it names none. */
interface Giver {
  readonly vendor: "msg91" | "instagram";
  readonly hosts: RegExp | null;
}

export async function readPhotoAt(
  deps: VendorFetchDependencies,
  giver: Giver,
  url: string,
  left = MOST_REDIRECTS,
): Promise<PhotoRead> {
  const { vendor, hosts } = giver;
  const response = await vendorFetch(deps, { vendor, step: "read_photo", timeoutMs: TIMEOUT_MS }, url, {
    redirect: "manual",
  });
  if (response instanceof VendorUnreachable) return { ok: false, gone: false };
  const onTo = response.headers.get("Location");
  if (response.status >= 300 && response.status < 400 && onTo !== null) {
    const next = URL.parse(onTo, url);
    if (next?.protocol !== "https:" || hosts?.test(next.hostname) === false || left === 0)
      return { ok: false, gone: true };
    return readPhotoAt(deps, giver, next.href, left - 1);
  }
  if (!response.ok) return { ok: false, gone: response.status === 404 || response.status === 410 };
  try {
    const bytes = await cappedBody(response, CLIENT_PHOTO_BYTES);
    return bytes === null ? { ok: false, gone: true } : { ok: true, bytes };
  } catch {
    return { ok: false, gone: false };
  }
}
