// The words a client's chat keeps of a message, as it went (src/queues/send-content.ts;
// docs/decisions/0388-every-message-in-the-chat.md): the approved text in the language it went in, or the message with
// buttons sent in the chat, its buttons by their names and never the address one opens. Every name is made up.

import { describe, expect, it } from "vitest";
import type { ButtonsMessage, MessagingProvider, SendResult } from "../../../src/providers/messaging/index.ts";
import type { Sendable } from "../../../src/queues/messaging.ts";
import { sendContent } from "../../../src/queues/send-content.ts";
import { fakeDependencies } from "../helpers.ts";

const WENT: SendResult = { ok: true, providerMessageId: "wa-1" };
const REFUSED: SendResult = { ok: false, transient: false, detail: "refused" };

/** What the chat keeps of a message sent by a provider that answers one with buttons as given. */
async function said(content: Partial<Sendable>, inChat: SendResult = WENT) {
  const messaging: MessagingProvider = {
    send: () => Promise.resolve(WENT),
    buttons: () => Promise.resolve(inChat),
    connection: () => Promise.resolve({ open: true }),
  };
  const message: Sendable = {
    template: "consultation_booked_v1",
    params: ["Rohit", "consultation", "Thu 24 Sep", "12–12:30 pm", "Imran", "", "", ""],
    ...content,
  };
  return (await sendContent(fakeDependencies({ messaging }), "+919810000001", message)).said;
}

const ENGLISH = {
  text: "Hi Rohit, you're booked.\nYour free consultation is Thu 24 Sep, 12–12:30 pm, at home. To change it, open the Mane Man app.",
  buttons: ["Open the Mane Man app"],
};

describe("the words kept of a template", () => {
  it("are the approved ones, whatever the Words page says, which WhatsApp does not send", async () => {
    expect(await said({ language: "en" })).toEqual(ENGLISH);
    expect(await said({ language: "en", wording: { text: "Booked, {{1}}." } })).toEqual(ENGLISH);
  });

  it("are Hindi where it went in Hindi", async () => {
    const params = ["Rohit", "कंसल्टेशन", "गुरु 24 सितंबर", "दोपहर 12 से 12:30", "Imran", "", "", ""];
    expect(await said({ language: "hi", params })).toEqual({
      text: "नमस्ते Rohit, आपकी बुकिंग हो गई।\nआपका मुफ़्त कंसल्टेशन गुरु 24 सितंबर, दोपहर 12 से 12:30 बजे के बीच, आपके घर पर है। बदलने के लिए Mane Man ऐप खोलें।",
      buttons: ["ऐप खोलें"],
    });
  });

  it("are none where the WhatsApp bridge sent the Words page's own", async () => {
    expect(await said({ wording: { text: "Booked, {{1}}." } })).toBeNull();
  });

  it("are none where nothing went", async () => {
    const url = () => Promise.reject(new Error("no link"));
    expect(await said({ language: "en", media: { url, type: "image/png" } })).toBeNull();
  });
});

describe("the words kept of a message with buttons", () => {
  const replies: ButtonsMessage["buttons"] = {
    kind: "replies",
    replies: [
      { id: "menu_book", title: "Book consultation" },
      { id: "menu_talk", title: "Talk to us" },
    ],
  };

  it("are its own and its buttons' names", async () => {
    expect(await said({ language: "en", inChat: { text: "Your new look.", buttons: replies } })).toEqual({
      text: "Your new look.",
      buttons: ["Book consultation", "Talk to us"],
    });
  });

  it("leave out the address its button opens", async () => {
    const buttons = { kind: "link", title: "Pay now", url: "https://maneman.in/pay/secret" } as const;
    expect(await said({ language: "en", inChat: { text: "Your payment is due.", buttons } })).toEqual({
      text: "Your payment is due.",
      buttons: ["Pay now"],
    });
  });

  it("are the template's where WhatsApp refused it and the template went", async () => {
    expect(await said({ language: "en", inChat: { text: "Your new look.", buttons: replies } }, REFUSED)).toEqual(
      ENGLISH,
    );
  });
});
