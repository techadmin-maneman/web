// A message handed to the provider (./messaging.ts): in the chat with its buttons, where it has them and WhatsApp takes
// them; else as its template.

import type { Dependencies } from "../dependencies.ts";
import type { SendResult } from "../providers/messaging/index.ts";
import type { Sendable } from "./messaging.ts";

/** The message with buttons, where there is one; null where there is none, or it was refused and the template goes. */
async function sendInChat(
  deps: Dependencies,
  to: string,
  { inChat }: Sendable,
  picture: string | undefined,
): Promise<SendResult | null> {
  if (inChat === undefined || deps.messaging.buttons === undefined) return null;
  const result = await deps.messaging.buttons(to, { ...inChat, ...(picture === undefined ? {} : { picture }) });
  const refused = !result.ok && !result.transient && result.bridgeDown !== true && result.unconfirmed !== true;
  return refused ? null : result;
}

/** The provider's answer. A throw, minting the image's link or sending, is a failure worth trying again. */
export async function sendContent(deps: Dependencies, to: string, content: Sendable): Promise<SendResult> {
  try {
    const media =
      content.media === undefined ? undefined : { url: await content.media.url(), type: content.media.type };
    const inChat = await sendInChat(deps, to, content, media?.url);
    if (inChat !== null) return inChat;
    return await deps.messaging.send({
      to,
      template: content.template,
      params: content.params,
      ...(content.language === undefined ? {} : { language: content.language }),
      ...(media === undefined ? {} : { media }),
      ...(content.stopLink === undefined ? {} : { stopLink: content.stopLink }),
      ...(content.wording === undefined ? {} : { wording: content.wording }),
    });
  } catch (error) {
    return { ok: false, transient: true, detail: `threw ${error instanceof Error ? error.name : "error"}` };
  }
}
