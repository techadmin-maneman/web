// The widths a layout changes at: one list for every surface. A stylesheet writes one of these conditions as it is,
// since a media condition takes no custom property, and test/node/packages/brand-breakpoints.test.ts holds every
// stylesheet to the list; a script reads the same condition here for matchMedia.

export const MEDIA = {
  /** A phone held upright. */
  phone: "(max-width: 600px)",
  /** The smallest phones on sale, held upright. */
  smallPhone: "(max-width: 375px)",
  /** A phone at text a third larger: a record's head no longer holds a word between its mark and one action. */
  recordHead: "(max-width: 340px)",
  /** Anything wider than a phone held upright: a table drawn as rows, not cards. */
  beyondPhone: "(min-width: 601px)",
  /** A phone, or a narrow window: the site's one-column layouts. */
  narrow: "(max-width: 760px)",
  /** Anything wider than narrow. */
  beyondNarrow: "(min-width: 761px)",
  /** A laptop or wider: the two-column pages, the console's tray beside its grid. */
  wide: "(min-width: 1024px)",
  /** Anything short of wide. */
  belowWide: "(max-width: 1023px)",
  /** Short of a desktop: a page's own side menu runs across its top, so its tables have the width. */
  belowDesk: "(max-width: 1279px)",
  /** Short of a full desk: the console's two uneven parts of a page stand one over the other. */
  belowFullDesk: "(max-width: 1419px)",
} as const;

/**
 * The sizes a part changes at by the room its own box has, as its container (`@container <name> <condition>`), written
 * as they are, as the media conditions are, and held to this list by the same test.
 */
export const CONTAINER = {
  /** Under it a row of five short names, as the live card's stages, no longer fits at the scale's smallest size. */
  fiveNames: "(width < 13rem)",
  /** Under it a price's amount leaves no whole word of its name room beside it: beneath the name, then. */
  amountBeside: "(width < 13rem)",
  /** Under it a drive's line in Hindi has no room for its icon. */
  driveLine: "(width < 12.5rem)",
  /** Under it three times to a row leave a time too narrow for its note, as "Recommended": two to a row, then. */
  timeNote: "(width < 18.5rem)",
  /** Under it three hair loss stages to a row break a stage's name in two: two to a row, then. */
  stageNames: "(width < 17rem)",
  /** Under it a search's panel leaves a result's name no room beside what goes with it: beneath the name, then. */
  resultBeside: "(width < 16.25rem)",
  /** Under it two figures to a row leave an amount in the lakhs too narrow for its tile: one to a row, then. */
  statPairs: "(width < 27rem)",
  /** Under it two actions beside a chat's name leave its chip no room: less between them, then. */
  chatHead: "(width < 21rem)",
  /** Under it the line saying how long a chat has waited has no room beside those actions: beneath them, then. */
  chatWaiting: "(width < 30rem)",
  /** Under it the forecast's four columns run past a small phone whose text is drawn larger: smaller words, then. */
  forecastColumns: "(width < 15.5rem)",
  /** From it two short lists stand side by side; then two parts of a console page, at a laptop's width; then two of which one is the wider. */
  pairBeside: "(width >= 600px)",
  partsBeside: "(width >= 960px)",
  /** From it two tables of six columns stand side by side, every word of a row on one line. */
  tablesBeside: "(width >= 1400px)",
  widerBeside: "(width >= 1100px)",
  /** Under it a record's badges have no room beside its title: a line of their own, then. */
  titleBeside: "(width < 7rem)",
  /** Under it a page's long title has no room beside its action, at text a third larger: the action beneath, then. */
  actionBeside: "(width < 321px)",
  /** Under it a calendar's longest month, "September 2026", no longer fits a line between its arrows: every year beneath, then. */
  monthName: "(width < 13.8rem)",
  /** Under it the words over a picture stand nearer its edges. */
  smallPicture: "(width < 120px)",
  /** Under it a day with its year, or a time with how long it is, does not fit its box: nearer its edges, then, or beneath. */
  pickerWords: "(width < 10rem)",
  /** Under it a calendar's weekdays would run together: every other one a line beneath, then. */
  weekdays: "(width < 11.2rem)",
  /** Under it, in the row's own letters, a fact's name and its value have no room side by side: the value beneath, then. */
  factRow: "(width < 18.66em)",
  /** The city hero's code step: its name and the number the code went to, on one line or two. */
  heroCode: "(width < 19.5rem)",
  /** Under it the door camera's frame no longer clears its prompt: in the middle of the room above it, then. */
  doorView: "(height < 21rem)",
  /** Under each, a client's tabs stand closer together again, to keep to one line beside the page's second column. */
  clientTabs: "(width < 47rem)",
  clientTabsClosest: "(width < 45rem)",
  /** From it four figures stand in one row, each with room for a long amount. */
  fourStats: "(width >= 64rem)",
  /** Under each, one more of a wide table's columns gives way, its value beneath another's (@maneman/ui/Table). */
  tableEarly: "(width < 69rem)",
  /** A table as wide as a full desk gives it, every column drawn. */
  beyondTableEarly: "(width >= 69rem)",
  tableFirst: "(width < 54rem)",
  /** A table with every column but those that give way early. */
  beyondTableFirst: "(width >= 54rem)",
  tableSecond: "(width < 50rem)",
  /** Under it a fifth of the tools' table no longer holds a cost in lakhs to the paisa: a larger share, then. */
  toolCost: "(width < 44rem)",
  tableThird: "(width < 40rem)",
  /** Under it the site's header no longer holds the lockup, the free consultation and the menu side by side. */
  siteHeader: "(max-width: 328px)",
} as const;
