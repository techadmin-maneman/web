// Schema.org data for search engines, from content: the company and the site, the business, its hours and its
// WhatsApp, and its FAQ on the home page, each guide as an article, each hair system as a product with its own FAQ, and
// the way back to the home page from each page a level down. None gives a price: the site gives none
// (docs/decisions/0103-the-home-pages-first-copy-round.md). The hours are Customer Care's, every day
// (docs/decisions/0325-search-pages-and-opening-hours.md).

import type { Guide } from "../content/guides.ts";
import type { HairSystem, Question } from "../content/hair-systems.ts";
import { business, call, faq, socialLinks, whatsapp } from "../content/site.ts";
import { plainSpaces } from "@maneman/web-kit/kept-whole";
import { whatsappChat } from "@maneman/web-kit/whatsapp";
import { CARE_CLOSES, CARE_OPENS } from "./care-times.ts";
import { fullName, hairSystemPath } from "./hair-systems.ts";
import { SERVED_CITIES } from "./served-cities.ts";
import { LINK_CARD } from "./link-card.ts";
import { SITE_ORIGIN } from "./site-origin.ts";

const CONTEXT = "https://schema.org";

/** The company, by the address every other block names it with. */
const ORGANIZATION_ID = `${SITE_ORIGIN}/#organization`;

/** The square mark search engines show beside the name, navy on white as their pages are light. */
const LOGO = `${SITE_ORIGIN}/logo-512.png`;

/**
 * The number search engines show: the line to call (ADR 0344), kept apart from WhatsApp's, so a change of the WhatsApp
 * number never moves it.
 */
function telephone(): string | undefined {
  if (call.publish) return `+${call.number}`;
  return undefined;
}

/** The company as a block names it: an article's author and publisher. */
const company = () => ({
  "@type": "Organization",
  "@id": ORGANIZATION_ID,
  name: business.name,
  url: `${SITE_ORIGIN}/`,
});

/** The company's pages elsewhere, which search engines take as the same company's. */
const sameAs = (): string[] => (socialLinks.publish ? socialLinks.links.map((link) => link.href) : []);

export function organization(): object {
  return { "@context": CONTEXT, ...company(), logo: LOGO, sameAs: sameAs() };
}

export function webSite(): object {
  return {
    "@context": CONTEXT,
    "@type": "WebSite",
    "@id": `${SITE_ORIGIN}/#website`,
    name: business.name,
    url: `${SITE_ORIGIN}/`,
    publisher: { "@id": ORGANIZATION_ID },
  };
}

/** Every day of the week, as Care work it. */
const EVERY_DAY = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

const careHours = () => ({
  "@type": "OpeningHoursSpecification",
  dayOfWeek: EVERY_DAY,
  opens: CARE_OPENS,
  closes: CARE_CLOSES,
});

/** The way to Care: the line to call, and a chat on WhatsApp, while they are published, in Care's hours. */
function contactPoint(number: string | undefined): object {
  if (number === undefined) return {};
  return {
    contactPoint: {
      "@type": "ContactPoint",
      contactType: "customer service",
      telephone: number,
      url: whatsappChat(whatsapp.number),
      hoursAvailable: careHours(),
    },
  };
}

export function localBusiness(): object {
  const number = telephone();
  return {
    "@context": CONTEXT,
    "@type": "LocalBusiness",
    "@id": `${SITE_ORIGIN}/#business`,
    name: business.name,
    description: business.description,
    url: `${SITE_ORIGIN}/`,
    image: `${SITE_ORIGIN}${LINK_CARD}`,
    logo: LOGO,
    parentOrganization: { "@id": ORGANIZATION_ID },
    hasMap: business.googleProfile,
    sameAs: [business.googleProfile],
    areaServed: SERVED_CITIES.map((name) => ({ "@type": "City", name })),
    openingHoursSpecification: [careHours()],
    ...(number === undefined ? {} : { telephone: number }),
    ...contactPoint(number),
  };
}

/** A page's questions: the home page's unless it has its own. */
export function faqPage(items: readonly Question[] = faq.items): object {
  return {
    "@context": CONTEXT,
    "@type": "FAQPage",
    mainEntity: items.map((item) => ({
      "@type": "Question",
      name: item.q,
      acceptedAnswer: { "@type": "Answer", text: item.a },
    })),
  };
}

/** A guide, written and published by the company, at its own address. */
export function guideArticle(guide: Guide): object {
  const url = `${SITE_ORIGIN}/guides/${guide.slug}`;
  return {
    "@context": CONTEXT,
    "@type": "Article",
    headline: guide.title,
    description: guide.description,
    datePublished: guide.published,
    dateModified: guide.updated,
    author: company(),
    publisher: { ...company(), logo: LOGO },
    image: `${SITE_ORIGIN}${LINK_CARD}`,
    mainEntityOfPage: url,
    url,
  };
}

/** A hair system as a product of the company's, by what its base is made of: no price, and no ratings. */
export function hairSystemProduct(system: HairSystem, image: string): object {
  return {
    "@context": CONTEXT,
    "@type": "Product",
    name: fullName(system),
    description: system.description,
    category: "Hair patch",
    material: system.parts[0]?.title,
    brand: { "@type": "Brand", name: business.name },
    image: new URL(image, SITE_ORIGIN).href,
    url: `${SITE_ORIGIN}${hairSystemPath(system.slug)}`,
  };
}

/** The way back from a page, each step a name and its address: Home › Guides › the guide. */
export function breadcrumbs(trail: readonly { readonly name: string; readonly path: string }[]): object {
  return {
    "@context": CONTEXT,
    "@type": "BreadcrumbList",
    itemListElement: trail.map((step, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: step.name,
      item: new URL(step.path, SITE_ORIGIN).href,
    })),
  };
}

/** One block of structured data as a page carries it: JSON that can never close its own script element. */
export function jsonLd(data: object): string {
  return plainSpaces(JSON.stringify(data)).replace(/</g, "\\u003c");
}
