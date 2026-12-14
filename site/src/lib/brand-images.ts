// The images the brand kit asks for beyond the page itself, drawn at build
// time from design/brand: the card links show when shared (the logo on ink),
// the favicons and favicon.ico, and the home-screen icons, each the gilt mark
// on ink, and the mark search engines show, navy on white for their light pages
// (docs/decisions/0409-the-new-logo.md), by the apps' own helper
// (packages/brand/images.ts).

import { HOME_SCREEN_MARK, icoOf, onGround, TAB_MARK } from "@maneman/brand/images";
import mark from "../../../design/brand/mark-gilt.svg?raw";
import navyMark from "../../../design/brand/mark-navy.svg?raw";
import logo from "../../../design/brand/logo-gilt.svg?raw";
import { colourOf } from "@maneman/brand/colours";
import tokens from "@maneman/brand/tokens.css?raw";
import { LINK_CARD_LOGO_WIDTH } from "./link-card.ts";

/** A colour from tokens.css, so the images use the site's one set of values. */
export function token(name: string): string {
  return colourOf(name, tokens);
}

const onInk = (svg: string, size: { width: number; height: number }, artWidth: number): Promise<Uint8Array> =>
  onGround(svg, size, artWidth, token("--ink"));

/** 1200 × 630, the size Open Graph and X cards use. */
export const OG_IMAGE = { width: 1200, height: 630 } as const;

export function openGraphImage(): Promise<Uint8Array> {
  return onInk(logo, OG_IMAGE, LINK_CARD_LOGO_WIDTH);
}

export function appleTouchIcon(): Promise<Uint8Array> {
  return homeScreenIcon(180);
}

/** The icons a manifest names, for "Add to Home screen", drawn as the touch icon is. */
export const HOME_SCREEN_SIZES = [192, 512] as const;
export type HomeScreenSize = (typeof HOME_SCREEN_SIZES)[number];

export function homeScreenIcon(size: HomeScreenSize | 180): Promise<Uint8Array> {
  return onInk(mark, { width: size, height: size }, Math.round(size * HOME_SCREEN_MARK));
}

/** The square mark search engines show beside the company's name (structured-data.ts). */
export function searchMark(): Promise<Uint8Array> {
  const size = 512;
  return onGround(navyMark, { width: size, height: size }, Math.round(size * HOME_SCREEN_MARK), token("--white-000"));
}

/** The browser tab's icon sizes. */
export const FAVICON_SIZES = [16, 32, 48] as const;
export type FaviconSize = (typeof FAVICON_SIZES)[number];

export function faviconImage(size: FaviconSize): Promise<Uint8Array> {
  return onInk(mark, { width: size, height: size }, Math.round(size * TAB_MARK));
}

/** The three favicons in one file, for the browsers and crawlers that ask for /favicon.ico whatever a page links. */
export async function faviconIco(): Promise<Uint8Array> {
  return icoOf(await Promise.all(FAVICON_SIZES.map(async (size) => ({ size, png: await faviconImage(size) }))));
}
