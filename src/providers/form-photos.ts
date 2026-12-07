// A photograph sent in our form inside WhatsApp (docs/decisions/0378-the-try-on-inside-whatsapp.md): fetched from
// WhatsApp's servers, where it waits locked, and made the size the try-on takes by Cloudflare Images (the IMAGES binding),
// as the browser makes one sent on the site.

import { MAX_FORM_PHOTO_BYTES } from "../config/look-form.ts";
import type { Logger } from "../log.ts";
import { streamOf } from "./cards.ts";
import { vendorFetch, VendorUnreachable } from "./vendor-fetch.ts";

/** WhatsApp waits ten seconds for the form's answer, and the photograph is the longest part of it. */
const FETCH_TIMEOUT_MS = 6_000;

/** What locking adds to a file, at most. */
const LOCK_BYTES = 64;

export interface FormPhotos {
  /** The locked file at an address WhatsApp gave; null where it does not come, or is not WhatsApp's. */
  fetch(url: string): Promise<Uint8Array | null>;
  /** The photograph as a JPEG, upright, no longer than this on its long side; null where it is no picture. */
  jpeg(photo: Uint8Array, size: { readonly longSide: number; readonly quality: number }): Promise<Uint8Array | null>;
}

/** Whether an address is one of WhatsApp's own servers. */
function isWhatsApps(url: string): boolean {
  const { protocol, hostname } = URL.parse(url) ?? { protocol: "", hostname: "" };
  return protocol === "https:" && hostname.endsWith(".whatsapp.net");
}

export function createFormPhotos(
  images: ImagesBinding,
  deps: { readonly fetch: typeof fetch; readonly log: Logger },
): FormPhotos {
  const unfetched = (reason: string): null => {
    deps.log.warn("whatsapp_photo_unfetched", { reason });
    return null;
  };
  return {
    async fetch(url) {
      if (!isWhatsApps(url)) return unfetched("not WhatsApp's");
      const call = { vendor: "whatsapp-media", step: "photo", timeoutMs: FETCH_TIMEOUT_MS } as const;
      const response = await vendorFetch(deps, call, url, { redirect: "manual" });
      if (response instanceof VendorUnreachable) return unfetched(response.reason);
      if (!response.ok) return unfetched(`HTTP ${String(response.status)}`);
      const most = MAX_FORM_PHOTO_BYTES + LOCK_BYTES;
      if (Number(response.headers.get("Content-Length") ?? "0") > most) {
        await response.body?.cancel();
        return unfetched("too large");
      }
      try {
        const bytes = new Uint8Array(await response.arrayBuffer());
        return bytes.byteLength > most ? unfetched("too large") : bytes;
      } catch (error) {
        return unfetched(error instanceof Error ? error.name : "error");
      }
    },

    async jpeg(photo, { longSide, quality }) {
      try {
        const made = await images
          .input(streamOf(photo))
          .transform({ width: longSide, height: longSide, fit: "scale-down" })
          .output({ format: "image/jpeg", quality });
        return new Uint8Array(await made.response().arrayBuffer());
      } catch (error) {
        deps.log.warn("whatsapp_photo_unread", { reason: error instanceof Error ? error.name : "error" });
        return null;
      }
    },
  };
}
