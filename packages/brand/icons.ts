// The design's line icons, as path data in a 24 × 24 box, drawn with round caps at one of two strokes and one of
// five sizes, and WhatsApp's own mark, drawn filled. All are drawn in currentColor, so a component sets their colour
// through CSS. Every glyph a surface draws is here.
//
// Four glyphs are Lucide's, each joined into one path and drawn at the set's strokes: copy, flag, more and wrench
// (docs/decisions/0369-glyphs-from-lucide.md).
// Lucide 1.70.0. ISC License. Copyright (c) 2026 Lucide Icons and Contributors. Permission to use, copy, modify,
// and/or distribute this software for any purpose with or without fee is hereby granted, provided that the above
// copyright notice and this permission notice appear in all copies. THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR
// DISCLAIMS ALL WARRANTIES WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND
// FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY
// DAMAGES WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR
// OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.

/** The sizes an icon is drawn at, in pixels: a surface names one, and never a number of its own. */
export const ICON_SIZES = { xs: 14, sm: 18, md: 21, lg: 24, xl: 28 } as const;
export type IconSize = keyof typeof ICON_SIZES;

/** The set's stroke, and the heavier one the technician app draws for reading in the sun. */
export const ICON_STROKES = { regular: 1.6, heavy: 2 } as const;
export type IconWeight = keyof typeof ICON_STROKES;

/** The stroke the icon set is drawn at. */
export const ICON_STROKE = ICON_STROKES.regular;

/** The site's first icons. Frozen: the site's island bundles carry exactly these. */
export const ICONS = {
  tick: "M4 12.5 L9.5 18 L20 6",
  cross: "M6 6 L18 18 M18 6 L6 18",
  back: "M15 5 L8 12 L15 19",
  handleLeft: "M14 8 L10 12 L14 16",
  handleRight: "M10 8 L14 12 L10 16",
  plus: "M12 6 V18 M6 12 H18",
  minus: "M6 12 H18",
  selectArrow: "M6 10 L12 16 L18 10",
  download: "M12 4 V15 M7.5 10.5 L12 15 L16.5 10.5 M5 19 H19",
  whatsapp:
    "M20 11.5 C20 16.2 16.2 20 11.5 20 C9.9 20 8.4 19.6 7.2 18.8 L3.5 19.5 L4.3 15.9 C3.5 14.6 3 13.1 3 11.5 C3 6.8 6.8 3 11.5 3 C16.2 3 20 6.8 20 11.5 Z M8.8 8.2 C8.4 9.2 9 10.6 10 11.8 C11 13 12.4 13.8 13.4 13.6 L14.6 12.4 L13 11.2 L12 12 C11.4 11.6 10.6 10.8 10.2 10 L11 9 L9.8 7.6 Z",
  noPhoto:
    "M3.5 8 H7 L8.5 5.5 H15.5 L17 8 H20.5 V19 H3.5 Z M12 9.7 A3.8 3.8 0 0 1 12 17.3 A3.8 3.8 0 0 1 12 9.7 M4 4 L20 20",
  sending: "M12 3.5 A8.5 8.5 0 0 1 20.5 12",
} as const;

/**
 * WhatsApp's mark, filled as WhatsApp draws it, where the set's line drew a bubble whose handset read as a smudge at a
 * footer's or a button's size. Every other glyph, LinkedIn's and Instagram's among them, keeps the set's line. The
 * glyph is Simple Icons' (CC0); it fills its whole box, so an icon draws it at BRAND_MARK_INSET.
 */
export const BRAND_MARKS = {
  whatsapp:
    "M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z",
} as const;

/** The mark drawn within the set's margin, 3 to 21 of the box, so it stands the size of the icons beside it. */
export const BRAND_MARK_INSET = "translate(3 3) scale(0.75)";

/** Whether a path is one of BRAND_MARKS, which an icon draws filled rather than as a line. */
export const isBrandMark = (d: string): boolean => (Object.values(BRAND_MARKS) as readonly string[]).includes(d);

/** The company's pages elsewhere, in the site's footer, drawn in the set's own line. */
export const SOCIAL_ICONS = {
  linkedin:
    "M7 3.5 H17 A3.5 3.5 0 0 1 20.5 7 V17 A3.5 3.5 0 0 1 17 20.5 H7 A3.5 3.5 0 0 1 3.5 17 V7 A3.5 3.5 0 0 1 7 3.5 Z M8 10.5 V16.5 M8 7.7 V7.8 M11.5 16.5 V10.5 M11.5 13.2 C11.5 11.4 12.6 10.4 14 10.4 C15.4 10.4 16.5 11.4 16.5 13.2 V16.5",
  instagram:
    "M7 3.5 H17 A3.5 3.5 0 0 1 20.5 7 V17 A3.5 3.5 0 0 1 17 20.5 H7 A3.5 3.5 0 0 1 3.5 17 V7 A3.5 3.5 0 0 1 7 3.5 Z M12 8 A4 4 0 0 1 12 16 A4 4 0 0 1 12 8 M17 6.9 V7",
} as const;

/** The nine glyphs the apps add (design/phase2/Client App.dc.html, the icons board). */
export const APP_ICONS = {
  visitCredit: "M12 3.5 A8.5 8.5 0 0 1 12 20.5 A8.5 8.5 0 0 1 12 3.5 M8 12 L11 15 L16.5 9",
  holdTimer: "M9 3 H15 M12 3 V7 M12 7 A6.5 6.5 0 0 1 12 20 A6.5 6.5 0 0 1 12 7 M12 11 V14",
  compare: "M12 4 V20 M4.5 8 H9 V16 H4.5 Z M15 8 H19.5 V16 H15 Z",
  taxDocument: "M6 3.5 H14 L18 7.5 V20.5 H6 Z M14 3.5 V7.5 H18 M9 12 H15 M9 16 H13",
  share: "M12 15 V4 M8 8 L12 4 L16 8 M5 14 V20 H19 V14",
  referral:
    "M9 8 A2.5 2.5 0 0 1 9 13 A2.5 2.5 0 0 1 9 8 M4 20 C4 16.6 6.2 15 9 15 C11.8 15 14 16.6 14 20 M16 6 L18 8 L16 10 M18 8 H13.5",
  offline: "M4 8 C9 4 15 4 20 8 M7.5 12 C10.5 9.8 13.5 9.8 16.5 12 M12 16.5 V16.6 M3 3 L21 21",
  uploadQueue: "M12 14 V5 M8.5 8.5 L12 5 L15.5 8.5 M4.5 15 V19.5 H19.5 V15 M8 17.2 H16",
  pieceId: "M4 6 V18 M7 7 V17 M10 7 V17 M13.5 7 V17 M17 7 V17 M20 6 V18",
} as const;

/**
 * The glyphs the apps draw beyond the two sets, each declared once here
 * rather than once in each app. An app's own icons.ts keeps only
 * the glyphs no other app draws.
 */
export const GLYPHS = {
  /** A row that opens its detail: a past visit in the client app, a job in the technician app. */
  chevron: "M9 5 L16 12 L9 19",
  /** Beside the client app's "Read automatically": the WhatsApp glyph's bubble without its handset. */
  bubble:
    "M20 11.5 C20 16.2 16.2 20 11.5 20 C9.9 20 8.4 19.6 7.2 18.8 L3.5 19.5 L4.3 15.9 C3.5 14.6 3 13.1 3 11.5 C3 6.8 6.8 3 11.5 3 C16.2 3 20 6.8 20 11.5 Z",
  /** Beside the pay step's "Slot held": a clock face. */
  clock: "M12 3.5 A8.5 8.5 0 0 1 12 20.5 A8.5 8.5 0 0 1 12 3.5 M12 7.5 V12 L15 14.5",
  /** A referral card's two other ways to share: to another app, and by copying the link. */
  otherApps:
    "M8 7 H6 A2 2 0 0 0 4 9 V18 A2 2 0 0 0 6 20 H18 A2 2 0 0 0 20 18 V9 A2 2 0 0 0 18 7 H16 M12 3 V13 M8.5 6.5 L12 3 L15.5 6.5",
  copyLink: "M9.5 13.5 L14.5 8.5 M8 11 L6 13 A3.5 3.5 0 0 0 11 18 L13 16 M11 8 L13 6 A3.5 3.5 0 0 1 18 11 L16 13",
  /** Copy, beside the way in on a technician's job: one sheet over another (Lucide's copy). */
  copy: "M10 8h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H10a2 2 0 0 1-2-2V10a2 2 0 0 1 2-2zM4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2",
  /** A label tied to a piece, beside the field it is typed in: typed, never scanned, so no barcode. */
  tag: "M3.5 3.5 H12 L20.5 12 L12 20.5 L3.5 12 Z M8 6.8 A1.2 1.2 0 0 1 8 9.2 A1.2 1.2 0 0 1 8 6.8",
  /** Safety, in a visit's header: the SOS, ops' line and 112. */
  shield: "M12 3 L19.5 6 V11.5 C19.5 16 16.3 19.7 12 21 C7.7 19.7 4.5 16 4.5 11.5 V6 Z",
  /** Navigate, on the address. */
  pin: "M12 21 C7 16 4.5 12.6 4.5 9.5 A7.5 7.5 0 0 1 19.5 9.5 C19.5 12.6 17 16 12 21 Z M12 7 A2.6 2.6 0 0 1 12 12.2 A2.6 2.6 0 0 1 12 7",
  /** The technician's tabs: Me and Kit. The console draws Lucide's (./action-icons.ts). */
  person: "M12 4 A4 4 0 0 1 12 12 A4 4 0 0 1 12 4 M4.5 20 C5.5 16.2 8.4 14.2 12 14.2 C15.6 14.2 18.5 16.2 19.5 20",
  box: "M3.5 7.5 L12 3.5 L20.5 7.5 V16.5 L12 20.5 L3.5 16.5 Z M3.5 7.5 L12 11.5 L20.5 7.5 M12 11.5 V20.5",
  /** A search, in the shared search box and menu. */
  search: "M10.5 4 A6.5 6.5 0 0 1 10.5 17 A6.5 6.5 0 0 1 10.5 4 M15.3 15.3 L20 20",
  /** Three dots (Lucide's ellipsis), each a ring that a stroke of 1.6 or 2 fills. */
  more: "M11 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0M18 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0M4 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0",
  /** A value the console changes where it reads. */
  edit: "M4.5 19.5 L5.5 15 L15.5 5 L19 8.5 L9 18.5 Z M13.5 7 L17 10.5",
  /** The technician's alerts, at the head of Today, with how many are new. */
  bell: "M6 16.5 V11 A6 6 0 0 1 18 11 V16.5 L19.5 18.5 H4.5 Z M10 20.5 A2 2 0 0 0 14 20.5",
  /** The technician's Navigate, on the next job: the arrow a map's directions draw. */
  navigate: "M20 4 L3.5 11 L10.5 13.5 L13 20.5 Z",
  /** The technician's Scan, on a hair system arriving in the kit: a frame's four corners over a label's line. */
  scan: "M4 8 V4 H8 M16 4 H20 V8 M20 16 V20 H16 M8 20 H4 V16 M7 12 H17",
  /** The technician's day, saved and sent: a cloud. */
  cloud: "M7 18.5 H17 A4 4 0 0 0 17.6 10.5 A6 6 0 0 0 6.1 12.1 A3.3 3.3 0 0 0 7 18.5 Z",
  /** The technician's Schedule tab: a calendar with its days' lines. */
  schedule: "M3.5 5.5 H20.5 V20.5 H3.5 Z M3.5 10 H20.5 M8 3.5 V7 M16 3.5 V7 M7.5 13.5 H16.5 M7.5 17 H12.5",
  /** A client's page's Call. */
  phone:
    "M5 4.5 H8.5 L10 8.5 L8 10 C9 12.2 11.8 15 14 16 L15.5 14 L19.5 15.5 V19 C19.5 19.6 19 20 18.5 20 C10.5 19.5 4.5 13.5 4 5.5 C4 5 4.4 4.5 5 4.5 Z",
  /** A notice's icon (packages/ui/Notice.tsx), the redesign's own: a ringed i, and a warning triangle. */
  info: "M3 12 A9 9 0 1 0 21 12 A9 9 0 1 0 3 12 M12 11 V17 M12 7.5 V7.51",
  warning: "M12 3 L2 20 H22 Z M12 10 V14 M12 17.5 V17.51",
  /** The plus's upright alone (ICONS.plus less ICONS.minus): a disclosure's sign turns it away to leave the minus. */
  upright: "M12 6 V18",
} as const;

/** The client app's tab bar (design/phase2/Client App, the tabs() data). */
export const TAB_ICONS = {
  home: "M3 11 L12 4 L21 11 M5.5 10 V20 H18.5 V10 M10 20 V14.5 H14 V20",
  visits: "M3.5 5.5 H20.5 V20.5 H3.5 Z M3.5 10 H20.5 M8 3.5 V7 M16 3.5 V7",
  photos: "M3.5 8 H7 L8.5 5.5 H15.5 L17 8 H20.5 V19 H3.5 Z M12 9.7 A3.8 3.8 0 0 1 12 17.3 A3.8 3.8 0 0 1 12 9.7",
  payments: "M7 4 H16 M7 8.5 H16 M7 13 C12 13 14.5 11.5 14.5 8.5 C14.5 6 12.8 4 9.5 4 M7 13 H10.5 L17 20.5",
  refer: APP_ICONS.share,
} as const;

/**
 * The client app's redesign (design/client-redesign/Client App.prototype.html, its icons), each written as one path:
 * the prototype's rectangles and circles drawn as the lines they are.
 */
export const CLIENT_ICONS = {
  /** The tabs: Home, Visits and Photos. */
  home: "M3 10.5 L12 3 L21 10.5 V20 A1 1 0 0 1 20 21 H15 V15 H9 V21 H4 A1 1 0 0 1 3 20 Z",
  calendar:
    "M4.5 4.5 H19.5 A1.5 1.5 0 0 1 21 6 V19.5 A1.5 1.5 0 0 1 19.5 21 H4.5 A1.5 1.5 0 0 1 3 19.5 V6 A1.5 1.5 0 0 1 4.5 4.5 Z M3 9.5 H21 M8 2.5 V6.5 M16 2.5 V6.5",
  camera:
    "M3 8 A1 1 0 0 1 4 7 H7 L9 4.5 H15 L17 7 H20 A1 1 0 0 1 21 8 V19 A1 1 0 0 1 20 20 H4 A1 1 0 0 1 3 19 Z M12 9.2 A3.8 3.8 0 0 1 12 16.8 A3.8 3.8 0 0 1 12 9.2",
  /** Rewards' tab, and Home's invite row. */
  gift: "M3 8 H21 V12.5 H3 Z M5 12.5 V21 H19 V12.5 M12 8 V21 M12 8 S10.5 3.5 7.8 4.2 C5.6 4.8 7 8 12 8 Z M12 8 S13.5 3.5 16.2 4.2 C18.4 4.8 17 8 12 8 Z",
  /** The four hair systems compared. */
  layers: "M12 3 L21 8 L12 13 L3 8 Z M3 13 L12 18 L21 13",
  /** A question for Care. */
  help: "M12 3 A9 9 0 0 1 12 21 A9 9 0 0 1 12 3 M9.5 9.5 A2.5 2.5 0 1 1 13 11.8 C12.4 12.1 12 12.6 12 13.3 V14 M12 17 V17.3",
  /** Something that failed, or a missed visit. */
  alert: "M12 3 A9 9 0 0 1 12 21 A9 9 0 0 1 12 3 M12 7.5 V13 M12 16.2 V16.5",
  /** Reporting an issue (Lucide's wrench). */
  wrench:
    "M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.106-3.105c.32-.322.863-.22.983.218a6 6 0 0 1-8.259 7.057l-7.91 7.91a1 1 0 0 1-2.999-3l7.91-7.91a6 6 0 0 1 7.057-8.259c.438.12.54.662.219.984z",
  /** An issue raised (Lucide's flag). */
  flag: "M4 22V4a1 1 0 0 1 .4-.8A6 6 0 0 1 8 2c3 0 5 2 7.333 2q2 0 3.067-.8A1 1 0 0 1 20 4v10a1 1 0 0 1-.4.8A6 6 0 0 1 16 16c-3 0-5-2-8-2a6 6 0 0 0-4 1.528",
  /** A rating's star. */
  star: "M12 3 L14.7 8.6 L20.8 9.4 L16.3 13.6 L17.4 19.7 L12 16.8 L6.6 19.7 L7.7 13.6 L3.2 9.4 L9.3 8.6 Z",
  /** Only the client and their technician see a photograph. */
  lock: "M6.5 10.5 H17.5 A1.5 1.5 0 0 1 19 12 V19 A1.5 1.5 0 0 1 17.5 20.5 H6.5 A1.5 1.5 0 0 1 5 19 V12 A1.5 1.5 0 0 1 6.5 10.5 Z M8 10.5 V7.5 A4 4 0 0 1 16 7.5 V10.5",
  /** The before and after slider's knob. */
  swap: "M9 6 L4 12 L9 18 M15 6 L20 12 L15 18",
  /** An invoice or a receipt. */
  receipt: "M6 3 H18 V21 L15 19 L12 21 L9 19 L6 21 Z M9 8 H15 M9 12 H15",
  /** A card payment. */
  card: "M4.5 5 H19.5 A1.5 1.5 0 0 1 21 6.5 V17.5 A1.5 1.5 0 0 1 19.5 19 H4.5 A1.5 1.5 0 0 1 3 17.5 V6.5 A1.5 1.5 0 0 1 4.5 5 Z M3 10 H21",
  /** A bank transfer. */
  bank: "M3 9 H21 L12 3 Z M5 9 V18 M10 9 V18 M14 9 V18 M19 9 V18 M3 21 H21",
  /** Signing out. */
  logout: "M14 4 H19 V20 H14 M10 8 L6 12 L10 16 M6 12 H16",
  /** Trying again. */
  refresh: "M20 11 A8 8 0 1 0 17.7 16.7 M20 4 V11 H13",
  /** A hair system on its way. */
  truck:
    "M3 6 H14 V16 H3 Z M14 10 H18 L21 13 V16 H14 M7 17 A2 2 0 1 0 7 21 A2 2 0 1 0 7 17 M17 17 A2 2 0 1 0 17 21 A2 2 0 1 0 17 17",
  /** The client's account. */
  user: "M12 4 A4 4 0 0 1 12 12 A4 4 0 0 1 12 4 M4 21 C5.2 17 8.3 15 12 15 S18.8 17 20 21",
  /** A conversation with Care. */
  chat: "M4 20 L5.3 16.1 A8 8 0 1 1 8 19 Z",
} as const;

/** The stage drawings' two lines: the head's outline, and the hair and the thinning zone within it. */
export const DRAWING_STROKES = { outline: 1.4, detail: 1.1 } as const;

/** The head outline behind the stage drawings, in a 64 × 74 box. */
export const HEAD_OUTLINE = "M32 5 C47 5 55 19 55 39 C55 58 45 69 32 69 C19 69 9 58 9 39 C9 19 17 5 32 5 Z";
