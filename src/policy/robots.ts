// Which browsers say they are a robot (docs/decisions/0399-one-tap-on-an-ad-one-landing.md): a search engine's or an ad
// platform's crawler, a page tester or an automated browser. They run a page's script as a person's browser does, so
// without this each would count as a visitor.

/** Cubot is a make of phone. */
const ROBOT =
  /(?<!cu)bot\b|crawl|spider|headless|lighthouse|facebookexternalhit|meta-external|GoogleOther|Google-InspectionTool|Google-Read-Aloud|Mediapartners-Google/i;

export function saysItIsARobot(userAgent: string | null): boolean {
  return userAgent !== null && ROBOT.test(userAgent);
}
