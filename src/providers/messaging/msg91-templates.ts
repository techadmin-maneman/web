// The templates MSG91 holds for our number: one submitted for WhatsApp's approval, and where each stands
// (docs/decisions/0442-new-wording-goes-to-whatsapp.md).
//
//   submit  POST https://control.msg91.com/api/v5/whatsapp/client-panel-template/          header `authkey`
//   list    GET  https://control.msg91.com/api/v5/whatsapp/get-template-client/<number>    header `authkey`

import { z } from "zod";
import type { Msg91Settings } from "../../config/msg91.ts";
import { vendorFetch, VendorUnreachable, type VendorFetchDependencies } from "../vendor-fetch.ts";

const TEMPLATES_URL = "https://control.msg91.com/api/v5/whatsapp";
export const SUBMIT_URL = `${TEMPLATES_URL}/client-panel-template/`;
export const listUrl = (integratedNumber: string): string => `${TEMPLATES_URL}/get-template-client/${integratedNumber}`;
const TIMEOUT_MS = 15_000;

/** `unknown` where no answer says whether MSG91 has it: it is looked for by its name, never sent again. */
export type Submitted =
  | { readonly outcome: "taken" | "not_now" | "unknown" }
  /** `reason` is a sentence of its own to show, null where it gave none; `said`, its answer as it came, for the log. */
  | { readonly outcome: "refused"; readonly reason: string | null; readonly said: string };

/** A template in one language, as WhatsApp has it. */
export interface HeldTemplate {
  readonly name: string;
  readonly language: string;
  readonly status: string;
  readonly category: string | null;
  readonly reason: string | null;
}

const text = z.string().nullish().catch(null);
const Stands = z.looseObject({
  status: text,
  category: text,
  reason: text,
  rejected_reason: text,
  rejection_reason: text,
});
const Held = Stands.extend({ name: z.string(), languages: z.array(Stands.extend({ language: z.string() })).catch([]) });
const Listed = z.looseObject({ hasError: z.literal(false).optional(), data: z.array(z.unknown()) });
const Answer = z.looseObject({
  hasError: z.boolean().optional(),
  status: text,
  errors: z.unknown().optional(),
  message: text,
});

/** A sentence as someone may read it: null for data, or nothing. */
export const plain = (said: unknown): string | null =>
  typeof said === "string" && /^\p{L}.*\s/su.test(said) ? said.slice(0, 300) : null;

const reasonOf = (from: z.infer<typeof Stands>) =>
  (from.rejected_reason ?? from.rejection_reason ?? from.reason)?.slice(0, 300) ?? null;

export function createMsg91Templates(settings: Msg91Settings, deps: VendorFetchDependencies) {
  const headers = { authkey: settings.authKey, accept: "application/json", "content-type": "application/json" };
  return {
    async submit(payload: object): Promise<Submitted> {
      const call = { vendor: "msg91", step: "submit_template", timeoutMs: TIMEOUT_MS } as const;
      const init = { method: "POST", headers, body: JSON.stringify(payload) };
      const response = await vendorFetch(deps, call, SUBMIT_URL, init);
      if (response instanceof VendorUnreachable || response.status >= 500) return { outcome: "unknown" };
      if ([401, 403, 429].includes(response.status)) return { outcome: "not_now" };
      const answer = Answer.safeParse(await response.json().catch(() => null)).data;
      if (answer === undefined) return { outcome: "unknown" };
      const isRefusal = !response.ok || answer.hasError === true || answer.status === "fail";
      // Only a clear yes is one: any other answer is looked for in the list, as a lost one is.
      if (!isRefusal)
        return { outcome: answer.hasError === false || answer.status === "success" ? "taken" : "unknown" };
      const said = JSON.stringify({ errors: answer.errors, message: answer.message }).slice(0, 300);
      return { outcome: "refused", reason: plain(answer.errors) ?? plain(answer.message), said };
    },

    /** Every template it holds, by language; null where it gave no list, or none we can read, which the log is told. */
    async list(): Promise<HeldTemplate[] | null> {
      const call = { vendor: "msg91", step: "list_templates", timeoutMs: TIMEOUT_MS } as const;
      const response = await vendorFetch(deps, call, listUrl(settings.integratedNumber), { headers });
      if (response instanceof VendorUnreachable || !response.ok) return null;
      const rows = Listed.safeParse(await response.json().catch(() => null)).data?.data;
      const templates = rows?.flatMap((each) => {
        const held = Held.safeParse(each).data;
        return (held?.languages ?? []).map((one) => ({
          name: held?.name ?? "",
          language: one.language,
          status: (one.status ?? "").toUpperCase(),
          category: (one.category ?? held?.category ?? null)?.toUpperCase() ?? null,
          reason: reasonOf(one),
        }));
      });
      // Rows none of which can be read are no empty list: by one, words WhatsApp has would be taken as never received.
      if (templates === undefined || (templates.length === 0 && rows?.length !== 0)) {
        deps.log.warn("message_words_list_unread", { rows: rows?.length ?? null });
        return null;
      }
      return templates;
    },
  };
}
