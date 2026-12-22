// How a visitor reaches the business.

import { CALL_DISPLAY, CALL_NUMBER, callLink, WHATSAPP_DISPLAY, WHATSAPP_NUMBER } from "@maneman/web-kit/whatsapp";
import { serviceArea } from "../service.ts";

/** The business WhatsApp number: the footer's, the legal pages', and every wa.me link. */
export const whatsapp = {
  publish: true,
  number: WHATSAPP_NUMBER,
  display: WHATSAPP_DISPLAY,
  label: `WhatsApp · ${WHATSAPP_DISPLAY}`,
  /** The words a chat begun from the site opens with, ahead of the visitor's reference ("(code M7K2Q9XP)"). */
  greeting: "Hi, I’d like to know more.",
};

/** The line to call, beside WhatsApp wherever the site asks a visitor to message us. */
export const call = {
  publish: true,
  number: CALL_NUMBER,
  href: callLink(CALL_NUMBER),
  label: `Call · ${CALL_DISPLAY}`,
  action: "Call us",
};

/** The company's pages elsewhere, in the footer under Company, and named to search engines as the company's. */
export const socialLinks = {
  publish: true,
  links: [
    { label: "LinkedIn", href: "https://www.linkedin.com/company/mane-man/" },
    { label: "Instagram", href: "https://www.instagram.com/maneman.official" },
  ],
};

/** The company, as its home page must name it (the Companies (Incorporation) Rules, 2014, rule 26). */
export const registered = {
  name: "Mane Man Private Limited",
  cin: "CIN U32904DC2026PTC475784",
  office: "Registered office: D-13, Ground Floor, CC Colony, Malka Ganj, Delhi 110007",
  grievances: "Grievances:",
  officer: "Adwate Kumar,",
  email: "grievance@maneman.in",
};

/**
 * The bar that asks for consent to the ad and measurement tags (site/src/components/ConsentBar.astro). The Privacy
 * Policy's Cookies section says the rest.
 */
export const consentBar = {
  publish: true,
  label: "Cookies",
  text: "We use cookies to analyse site traffic and measure our advertising. You can accept or decline them.",
  privacy: "Privacy Policy",
  accept: "Accept",
  decline: "Decline",
  /** In each footer: the bar back, to answer again. */
  change: "Cookie choices",
  /** The answer in force, said on the bar Cookie choices brought back. */
  chosen: { granted: "You’ve accepted them.", denied: "You’ve declined them." },
};

/** The booking form or the try-on, when it failed to draw: the way to us instead. */
export const islandFailed = {
  publish: true,
  message: "This didn’t load. Message us on WhatsApp or call us.",
  action: "Message us on WhatsApp",
};

/** The business as search engines read it (LocalBusiness). Only published facts. */
export const business = {
  name: "Mane Man",
  /** Our Google Business Profile, by the number Google knows it by: the one our review link opens. */
  googleProfile: "https://www.google.com/maps?cid=8557889806003376392",
  description: `Hair patches in 100% real human hair, fitted at your home across ${serviceArea}. The demo is free.`,
  /**
   * The cities a build that reads none from the console names: a local one, for its tests. A deploy's build names the
   * cities ops serve (site/src/lib/served-cities.ts).
   */
  areaServed: ["Gurgaon", "Delhi", "Noida", "Faridabad", "Ghaziabad"],
};
