// A photograph picked for a report, made small on the phone, so nothing of the original's metadata goes with it (no
// place, device or time).

import { smallJpeg } from "@maneman/web-kit/small-jpeg";

/** One the phone has not read by then is one it cannot. */
const READ_WITHIN_MS = 20_000;

async function small(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  try {
    return (await smallJpeg(bitmap, bitmap.width, bitmap.height)).blob;
  } finally {
    bitmap.close();
  }
}

/** The photograph, small enough to send; null for one the browser cannot read, as a HEIC some do not. */
export async function readable(file: File): Promise<Blob | null> {
  let late: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<null>((resolve) => {
    late = setTimeout(resolve, READ_WITHIN_MS, null);
  });
  const read = await Promise.race([small(file).catch(() => null), limit]);
  clearTimeout(late);
  return read;
}
