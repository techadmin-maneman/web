// The text of the call library's own item, "Mane Man" (docs/decisions/0454-the-call-library.md): what the site says
// (src/config/library.json) with the words last published over it, the rules Settings has now, and the areas served.

import SITE from "../../config/library.json" with { type: "json" };
import { indiaDate } from "../../lib/india-time.ts";
import { areasPart, ruleParts, type LibraryPart, type RulesNow } from "../../policy/library-rules.ts";
import { isOwnPatch } from "../../policy/own-patch.ts";
import { offeredServices } from "../booking/services.ts";
import { servedCities } from "../cities/served-cities.ts";
import type { OpsInputs } from "../platform/ops-settings.ts";
import { wordLine } from "../words/catalogue.ts";
import { latestPublish } from "../words/publish.ts";

const HELD = /\{\{([^{}]+)\}\}/g;

/** A part's lines with each held key read: the words published for it, else the code's. Spaces kept whole are plain. */
function read(part: LibraryPart, published: Readonly<Record<string, string>>): LibraryPart {
  const words = (key: string): string => {
    const now = published[key] ?? wordLine(key)?.text;
    if (now === undefined) throw new Error(`the call library names a line the site no longer has: ${key}`);
    return now;
  };
  return {
    title: part.title,
    lines: part.lines.map((line) => line.replace(HELD, (_, key: string) => words(key)).replaceAll("\u00a0", " ")),
  };
}

export function siteText(
  published: Readonly<Record<string, string>>,
  rules: RulesNow,
  served: { readonly cities: readonly string[]; readonly areas: Readonly<Record<string, readonly string[]>> },
): string {
  const parts = [...SITE.map((part) => read(part, published)), ...ruleParts(rules)];
  return [...parts, areasPart(served.cities, served.areas)]
    .map(({ title, lines }) => [title, ...lines].join("\n"))
    .join("\n\n");
}

/** The item's text as everything it is made from stands now. */
export async function siteTextNow(db: D1Database, inputs: OpsInputs, now: Date): Promise<string> {
  const [publish, services, served] = await Promise.all([
    latestPublish(db),
    offeredServices(db, indiaDate(now), ["service"]),
    servedCities(db),
  ]);
  const rules = {
    noticeHours: inputs.changeNoticeHours,
    lateCharges: inputs.lateChangeCharges,
    referral: inputs.referralReward,
    servicesOthers: services.some(({ kind, tier }) => isOwnPatch(kind, tier)),
  };
  return siteText(publish?.words ?? {}, rules, served);
}
