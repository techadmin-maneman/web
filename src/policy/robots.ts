// Which visits are a robot's (docs/decisions/0399-one-tap-on-an-ad-one-landing.md): a search engine's or an ad
// platform's crawler, a page tester or an automated browser. They run a page's script as a person's browser does, so
// without this each would count as a visitor.

/** What a browser says of itself where it is a robot. Cubot is a make of phone. */
const ROBOT =
  /(?<!cu)bot\b|crawl|spider|headless|lighthouse|facebookexternalhit|meta-external|GoogleOther|Google-InspectionTool|Google-Read-Aloud|Mediapartners-Google/i;

/**
 * The networks of Meta's and Google's own machines, by AS number: nobody browses from one. Both open an ad's page
 * from there as an ordinary phone, and say nothing of being a robot. Google Cloud's is no such network: some companies'
 * staff browse through it.
 */
const MACHINES: ReadonlySet<unknown> = new Set([
  32934, // Meta
  15169, // Google
]);

export function isARobot(visit: { readonly userAgent: string | null; readonly network: unknown }): boolean {
  return MACHINES.has(visit.network) || (visit.userAgent !== null && ROBOT.test(visit.userAgent));
}
