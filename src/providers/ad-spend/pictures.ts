// Our own copy of an ad's small picture (docs/decisions/0400-ad-spend-from-the-ad-accounts.md): Meta's address for it
// runs out within days, so the picture is kept as a data: address, small enough for a row of the database.

import { cappedBody } from "../../lib/capped-body.ts";
import { vendorFetch, VendorUnreachable, type VendorFetchDependencies } from "../vendor-fetch.ts";

const TIMEOUT_MS = 10_000;
/** Meta's thumbnails are 64 pixels across, a few kilobytes; anything larger is not one. */
const MAX_BYTES = 40_000;
const PICTURE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
/** Where Meta keeps its pictures; a redirect to anywhere else is not followed. */
const META_HOSTS = ["fbcdn.net", "facebook.com", "fbsbx.com", "cdninstagram.com"];
const MOST_REDIRECTS = 3;

export type CopyPicture = (url: string) => Promise<string | null>;

function isMetas(url: string): boolean {
  const { protocol, hostname } = URL.parse(url) ?? { protocol: "", hostname: "" };
  return protocol === "https:" && META_HOSTS.some((host) => hostname === host || hostname.endsWith(`.${host}`));
}

export const copyPictureWith =
  (deps: VendorFetchDependencies): CopyPicture =>
  async (url) => {
    if (!url.startsWith("https://")) return null;
    let address = url;
    for (let redirects = 0; ; redirects++) {
      const call = { vendor: "meta-ads", step: "ad_picture", timeoutMs: TIMEOUT_MS } as const;
      const answer = await vendorFetch(deps, call, address, { redirect: "manual" });
      if (answer instanceof VendorUnreachable) return null;
      const next = answer.status >= 300 && answer.status < 400 ? answer.headers.get("Location") : null;
      if (next !== null) {
        await answer.body?.cancel();
        address = URL.parse(next, address)?.href ?? "";
        if (redirects >= MOST_REDIRECTS || !isMetas(address)) return null;
        continue;
      }
      if (!answer.ok) return null;
      const type = (answer.headers.get("Content-Type") ?? "").split(";")[0]?.trim() ?? "";
      if (!PICTURE_TYPES.has(type)) return null;
      const bytes = await cappedBody(answer, MAX_BYTES).catch(() => null);
      if (bytes === null || bytes.length === 0) return null;
      return `data:${type};base64,${btoa(String.fromCharCode(...bytes))}`;
    }
  };
