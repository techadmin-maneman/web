// A push's words, sealed for the phone alone (src/providers/push-payload.ts): against the example RFC 8291 publishes in
// its Appendix A, whose values these are, and what is refused as no phone's keys.

import { describe, expect, it } from "vitest";
import { fromBase64Url, toBase64Url } from "../../../src/lib/base64url.ts";
import { arePushKeys, sealedPush } from "../../../src/providers/push-payload.ts";

const RFC_8291 = {
  said: "When I grow up, I want to be a watermelon",
  sender: "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8",
  d: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw",
  phone: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
  shared: "BTBZMqHH6r4Tts7J_aSIgg",
  salt: "DGv6ra1nlYgDCS1FRnbzlw",
  body:
    "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl" +
    "7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
} as const;

const PHONE = { p256dh: RFC_8291.phone, auth: RFC_8291.shared };

const bytes = (text: string): Uint8Array => fromBase64Url(text) ?? new Uint8Array();

/** The example's own key pair, in place of one made fresh. */
async function senderPair(): Promise<CryptoKeyPair> {
  const point = bytes(RFC_8291.sender);
  const x = toBase64Url(point.slice(1, 33));
  const y = toBase64Url(point.slice(33));
  const curve = { name: "ECDH", namedCurve: "P-256" };
  const [privateKey, publicKey] = await Promise.all([
    crypto.subtle.importKey("jwk", { kty: "EC", crv: "P-256", x, y, d: RFC_8291.d }, curve, true, ["deriveBits"]),
    crypto.subtle.importKey("raw", point, curve, true, []),
  ]);
  return { privateKey, publicKey };
}

describe("a push's words", () => {
  it("are sealed as the standard's own example is", async () => {
    const sealed = await sealedPush(RFC_8291.said, PHONE, { pair: await senderPair(), salt: bytes(RFC_8291.salt) });
    expect(sealed === null ? null : toBase64Url(sealed)).toBe(RFC_8291.body);
  });

  it("are sealed afresh each time, with nothing of them to be read", async () => {
    const [one, other] = await Promise.all([sealedPush("a visit today", PHONE), sealedPush("a visit today", PHONE)]);
    if (one === null || other === null) throw new Error("the keys are a phone's");
    expect(toBase64Url(one)).not.toBe(toBase64Url(other));
    expect(new TextDecoder().decode(one)).not.toContain("visit");
  });

  it("go to no keys that are not a phone's", async () => {
    const offCurve = toBase64Url(new Uint8Array(65).fill(4));
    expect(arePushKeys(PHONE)).toBe(true);
    expect(arePushKeys({ ...PHONE, p256dh: RFC_8291.phone.slice(0, 40) })).toBe(false);
    expect(arePushKeys({ ...PHONE, auth: "short" })).toBe(false);
    expect(arePushKeys({ ...PHONE, p256dh: "not base64url!" })).toBe(false);
    expect(await sealedPush("a visit today", { ...PHONE, p256dh: offCurve })).toBeNull();
  });
});
