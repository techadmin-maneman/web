// A photograph for an island to draw, made at build time as components/DesignPicture.astro's is. An island that draws
// its pictures again as it changes screens cannot be handed the page's own: Trusted Types refuses HTML given as text
// (docs/decisions/0206-trusted-types-and-a-nonce-per-page.md).

import { getImage } from "astro:assets";
import type { Picture } from "../content/site.ts";
import { designImage } from "./images.ts";

export interface IslandPicture {
  readonly alt: string;
  readonly sizes: string;
  readonly avif: string;
  readonly webp: string;
  readonly src: string;
}

/** A little under the usual 50: the photographs are the try-on's largest paint, and a phone's 4G fetches both. */
const QUALITY = 45;

export async function islandPicture(picture: Picture, sizes: string, widths: number[]): Promise<IslandPicture> {
  const src = designImage(picture.file);
  const [avif, webp] = await Promise.all([
    getImage({ src, widths, format: "avif", quality: QUALITY }),
    getImage({ src, widths, format: "webp" }),
  ]);
  return { alt: picture.alt, sizes, avif: avif.srcSet.attribute, webp: webp.srcSet.attribute, src: webp.src };
}
