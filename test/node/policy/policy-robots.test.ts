// Which visits are a robot's (src/policy/robots.ts): the crawlers and testers that run our pages, by what they say or
// by the network they run on, and no phone or computer a person opens them on.

import { describe, expect, it } from "vitest";
import { isARobot } from "../../../src/policy/robots.ts";

const PHONE =
  "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36";
/** Jio's, as most of our visitors' phones are on. */
const JIO = 55836;

describe("a robot, by what its browser says", () => {
  it.each([
    "Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
    "Mozilla/5.0 (iPhone; CPU iPhone OS 14_7_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/14.1.2 Mobile/15E148 Safari/604.1 (compatible; AdsBot-Google-Mobile; +http://www.google.com/mobile/adsbot.html)",
    "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
    "meta-externalads/1.1 (+https://developers.facebook.com/docs/sharing/webmasters/crawler)",
    "Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)",
    "Mozilla/5.0 (Linux; Android 5.0) AppleWebKit/537.36 (KHTML, like Gecko) Mobile Safari/537.36 (compatible; Bytespider; spider-feedback@bytedance.com)",
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/141.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36 Chrome-Lighthouse",
  ])("is one: %s", (browser) => {
    expect(isARobot({ userAgent: browser, network: JIO })).toBe(true);
  });

  it.each([
    PHONE,
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 400.0.0.0 (iPhone15,2; iOS 18_7; en_IN)",
    "Mozilla/5.0 (Linux; Android 13; CUBOT X70 Build/TP1A) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36",
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) GSA/400.0.0 Mobile/15E148 Safari/604.1",
  ])("is not one: %s", (browser) => {
    expect(isARobot({ userAgent: browser, network: JIO })).toBe(false);
  });

  it("is not one where it says nothing of itself", () => {
    expect(isARobot({ userAgent: null, network: undefined })).toBe(false);
  });
});

describe("a robot, by the network it runs on", () => {
  it.each([
    ["Meta's", 32934],
    ["Google's", 15169],
    ["Google Cloud's", 396982],
  ])("is one on %s own, though its browser passes for a phone", (_, network) => {
    expect(isARobot({ userAgent: PHONE, network })).toBe(true);
  });
});
