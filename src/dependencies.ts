// Everything the handlers use to reach outside the Worker: HTTP, the clock,
// the providers and alerts. Made for each invocation from the validated
// config, each provider when first used; tests pass their own.

import { PUBLIC_ORIGIN } from "./config/environments.ts";
import { createAlertOnce, createResolveAlert, type AlertOnce, type ResolveAlert } from "./domain/platform/alerts.ts";
import type { StaticConfig } from "./guard.ts";
import { createAccessVerifier, type AccessVerifier } from "./providers/cloudflare-access.ts";
import { createLogger, type Logger } from "./log.ts";
import { createAlert, createLeadNotice, type Alert, type LeadNotice } from "./providers/alerts.ts";
import { createBooksProvider, type BooksProvider } from "./providers/books/index.ts";
import { createExpenseProvider, type ExpenseProvider } from "./providers/expense/index.ts";
import { createCodeSender, type CodeSender } from "./providers/codes.ts";
import { agentsInUse } from "./domain/calls/call-agents.ts";
import type { AgentKeeper } from "./providers/calling/agents.ts";
import { createAgentKeeper, createCallingProvider, type CallingProvider } from "./providers/calling/index.ts";
import { createCardComposer, type CardComposer } from "./providers/cards.ts";
import { createCrmProvider, type CrmProvider } from "./providers/crm/index.ts";
import { createFormPhotos, type FormPhotos } from "./providers/form-photos.ts";
import { createImageProvider, type ImageProvider } from "./providers/image/index.ts";
import { createInstagram, type InstagramProvider } from "./providers/instagram.ts";
import { createMessagingProvider, type MessagingProvider } from "./providers/messaging/index.ts";
import { createPaymentsProvider, type PaymentsProvider } from "./providers/payments/index.ts";
import { BACKGROUND_TIMEOUT_MS, WAITED_TIMEOUT_MS } from "./providers/zoho-http.ts";
import { createGeocodeProvider, type GeocodeProvider } from "./providers/geocode/index.ts";
import { createRoutesProvider, type RoutesProvider } from "./providers/routes/index.ts";
import { createHrProvider, type HrProvider } from "./providers/hr/index.ts";
import { createPush, type Push } from "./providers/web-push.ts";
import { devNow } from "./lib/dev-clock.ts";

export interface Dependencies {
  readonly fetch: typeof fetch;
  readonly now: () => Date;
  readonly crm: CrmProvider;
  readonly image: ImageProvider;
  readonly messaging: MessagingProvider;
  /** Whoever places the calls of a flow; null where CALLING_PROVIDER is "none". */
  readonly calling: CallingProvider | null;
  /** Where our agents for the calls are kept, whether or not any call is placed; null where CALL_AGENTS_PROVIDER is "none". */
  readonly callAgents: AgentKeeper | null;
  /** Our Instagram account's messages; null where it is not linked (src/config/instagram.ts). */
  readonly instagram: InstagramProvider | null;
  readonly alert: Alert;
  /** An alert kept in D1 and told once, with its IDs and console link (src/domain/platform/alerts.ts). */
  readonly alertOnce: AlertOnce;
  /** Closes a kept alert, once what it was about is put right. */
  readonly resolveAlert: ResolveAlert;
  /** Posts a new lead to the chat space. */
  readonly notifyLead: LeadNotice;
  /** Checks the Cloudflare Access token on the ops surface. */
  readonly access: AccessVerifier;
  /** Sends the client app's login codes. */
  readonly codes: CodeSender;
  /** Zoho Books, for customers, invoices and receipts. */
  readonly books: BooksProvider;
  /** Zoho Expense's approved reports, paid with salary; null where it is not connected. */
  readonly expense: ExpenseProvider | null;
  /** Razorpay, for orders and refunds. */
  readonly payments: PaymentsProvider;
  /** The address search, and the coordinate the geofence measures against. */
  readonly geocode: GeocodeProvider;
  /** The dispatch board's drive times and day map; null where ROUTES_PROVIDER is "none". */
  readonly routes: RoutesProvider | null;
  /** Frappe HR, for staff records and leave; null where HR_PROVIDER is "none". */
  readonly hr: HrProvider | null;
  /** Draws a client's referral card from their first fit's photographs. */
  readonly cards: CardComposer;
  /** Fetches a photograph sent in our form inside WhatsApp. */
  readonly formPhotos: FormPhotos;
  /** Wakes a technician's phone to show its newest alert. */
  readonly push: Push;
}

/**
 * Who the calls are made for: a request someone is waiting on, or a queue
 * consumer or the cron, which nobody waits on. Zoho's calls in a request give
 * up sooner (src/providers/zoho-http.ts).
 */
type Caller = "request" | "background";

export type DependencyFactory = (env: Env, log: Logger, caller: Caller) => Dependencies;

/** Makes a value the first time it is asked for, and answers the same one after. */
function lazily<T>(make: () => T): () => T {
  let made: { readonly value: T } | undefined;
  return () => {
    made ??= { value: make() };
    return made.value;
  };
}

/** The alert space, the urgent space where there is one, and telling and closing alerts: each made when first used. */
function alertsFor(config: StaticConfig, deps: { db: D1Database; fetch: typeof fetch; now: () => Date; log: Logger }) {
  const { settings, environment } = config;
  const { db, fetch: httpFetch, now, log } = deps;
  const chat = (webhookUrl: string | null) => createAlert({ webhookUrl, environment, fetch: httpFetch, log });
  const alert = lazily(() => chat(settings.alertWebhookUrl));
  const urgent = lazily(() => (settings.urgentWebhookUrl === null ? null : chat(settings.urgentWebhookUrl)));
  return {
    alert,
    alertOnce: lazily(() => createAlertOnce({ db, alert: alert(), urgent: urgent(), now, environment, log })),
    resolveAlert: lazily(() => createResolveAlert({ db, now })),
  };
}

/** The vendors a key, a token or a site's address picks, each made when first used: places, drive times, HR, calls, Instagram. */
function keyedVendorsFor(config: StaticConfig, deps: { db: D1Database; fetch: typeof fetch; log: Logger }) {
  const { settings, providers, environment } = config;
  const { CALLING_PROVIDER: places, CALL_AGENTS_PROVIDER: keeps } = providers;
  const token = settings.calling?.webhookToken ?? null;
  // Where the agent that answers our line asks what it is told of a call (src/routes/hooks/callers.ts).
  const asks = token === null ? null : { url: `${PUBLIC_ORIGIN[environment]}/api/hooks/calls/caller`, token };
  return {
    geocode: lazily(() => createGeocodeProvider(providers.GEOCODE_PROVIDER, settings.geocode.apiKey, deps)),
    routes: lazily(() => createRoutesProvider(providers.ROUTES_PROVIDER, settings.routes.apiKey, deps)),
    hr: lazily(() => createHrProvider(providers.HR_PROVIDER, settings.frappe, deps)),
    // Made at once, as making either costs nothing.
    ready: {
      calling: createCallingProvider(places, settings.calling, { ...deps, agents: () => agentsInUse(deps.db, places) }),
      callAgents: createAgentKeeper(keeps, settings.calling && { ...settings.calling, environment, asks }, deps),
      instagram: settings.instagram === null ? null : createInstagram(settings.instagram.token, deps),
    },
  };
}

export function productionDependencies(config: StaticConfig): DependencyFactory {
  const { settings, providers, environment } = config;
  // A bare reference to the global fetch throws "Illegal invocation" in Workers when called as a method.
  const httpFetch: typeof fetch = (input, init) => fetch(input, init);
  // Locally, with the dev routes on, a run can move the clock (src/lib/dev-clock.ts).
  const now = settings.devRoutes ? devNow : (): Date => new Date();
  // Built once per isolate, so Access's signing keys are fetched once, not per request.
  const access = createAccessVerifier(settings.access, { fetch: httpFetch, now, log: createLogger() });
  // Each provider is made the first time it is used. Making every one on every invocation was half the CPU time of a
  // cron run that had nothing to do (docs/decisions/0009, "the cron's CPU time").
  return (env, log, caller) => {
    const timeoutMs = caller === "request" ? WAITED_TIMEOUT_MS : BACKGROUND_TIMEOUT_MS;
    const http = { fetch: httpFetch, log };
    const zoho = { ...http, db: env.DB, now, timeoutMs };
    const messaging = lazily(() => createMessagingProvider(settings.messaging, http));
    const { alert, alertOnce, resolveAlert } = alertsFor(config, { db: env.DB, fetch: httpFetch, now, log });
    const notifyLead = lazily(() => createLeadNotice({ webhookUrl: settings.leadWebhookUrl, environment, ...http }));
    const crm = lazily(() => createCrmProvider(settings.zohoCrm, zoho));
    const image = lazily(() => createImageProvider(settings.tryon.youcamApiKey, { ...settings.tryon, ...http, now }));
    const codes = lazily(() =>
      createCodeSender(providers.SMS_PROVIDER, settings.login.sms, { messaging: messaging(), ...http }),
    );
    const books = lazily(() => createBooksProvider(providers.BOOKS_PROVIDER, settings.zohoBooks, zoho));
    const payments = lazily(() => createPaymentsProvider(providers.PAYMENTS_PROVIDER, settings.razorpay, http));
    const cards = lazily(() => createCardComposer(env.IMAGES));
    const formPhotos = lazily(() => createFormPhotos(env.IMAGES, http));
    const push = lazily(() => createPush({ keys: settings.push, fetch: httpFetch, log, now }));
    const { geocode, routes, hr, ready } = keyedVendorsFor(config, { ...http, db: env.DB });
    return {
      fetch: httpFetch,
      now,
      access,
      get crm() {
        return crm();
      },
      get image() {
        return image();
      },
      get messaging() {
        return messaging();
      },
      ...ready,
      get alert() {
        return alert();
      },
      get alertOnce() {
        return alertOnce();
      },
      get resolveAlert() {
        return resolveAlert();
      },
      get notifyLead() {
        return notifyLead();
      },
      get codes() {
        return codes();
      },
      get books() {
        return books();
      },
      expense: createExpenseProvider(providers.BOOKS_PROVIDER, settings.zohoBooks, zoho),
      get payments() {
        return payments();
      },
      get geocode() {
        return geocode();
      },
      get routes() {
        return routes();
      },
      get hr() {
        return hr();
      },
      get cards() {
        return cards();
      },
      get formPhotos() {
        return formPhotos();
      },
      get push() {
        return push();
      },
    };
  };
}
