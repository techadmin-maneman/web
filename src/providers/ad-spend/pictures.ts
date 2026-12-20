// Our own copy of an ad's small picture (docs/decisions/0400-ad-spend-from-the-ad-accounts.md): Meta's address for it
// runs out within days, so the picture is kept as a data: address, small enough for a row of the database.

import { vendorFetch, VendorUnreachable, type VendorFetchDependencies } from "../vendor-fetch.ts";

const TIMEOUT_MS = 10_000;
/** Meta's thumbnails are 64 pixels across, a few kilobytes; anything larger is not one. */
const MAX_BYTES = 40_000;
const PICTURE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

export type CopyPicture = (url: string) => Promise<string | null>;

export const copyPictureWith =
  (deps: VendorFetchDependencies): CopyPicture =>
  async (url) => {
    if (!url.startsWith("https://")) return null;
    const answer = await vendorFetch(deps, { vendor: "meta-ads", step: "ad_picture", timeoutMs: TIMEOUT_MS }, url, {});
    if (answer instanceof VendorUnreachable || !answer.ok) return null;
    const type = (answer.headers.get("Content-Type") ?? "").split(";")[0]?.trim() ?? "";
    if (!PICTURE_TYPES.has(type)) return null;
    const bytes = new Uint8Array(await answer.arrayBuffer());
    if (bytes.length === 0 || bytes.length > MAX_BYTES) return null;
    return `data:${type};base64,${btoa(String.fromCharCode(...bytes))}`;
  };
