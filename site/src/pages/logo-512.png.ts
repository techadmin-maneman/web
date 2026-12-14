// The mark search engines show beside the company's name (lib/structured-data.ts): built from the brand kit at build time.
import { searchMark } from "../lib/brand-images.ts";

export async function GET(): Promise<Response> {
  return new Response(new Uint8Array(await searchMark()), { headers: { "Content-Type": "image/png" } });
}
