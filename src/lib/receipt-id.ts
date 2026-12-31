/**
 * The ID of the receipt a press made: a digest of the press's key, which the API makes and the console compares its own
 * presses by. The orders show a receipt's ID, and a key is never shown. As long as the ID made for a receipt with no
 * press, which Books takes as its bill's reference.
 */
export async function receiptIdOf(key: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key)));
  return [...digest.subarray(0, 18)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Whether a receipt's ID is made of its press. One of no press known is a UUID, dashes and all. */
export const isOfPress = (id: string): boolean => /^[0-9a-f]{36}$/.test(id);
