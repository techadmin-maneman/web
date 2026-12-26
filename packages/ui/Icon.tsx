import { BRAND_MARK_INSET, ICON_SIZES, ICON_STROKES, isBrandMark, type IconSize } from "@maneman/brand/icons";

/**
 * A line icon in a 24 px box, drawn in the surrounding text colour, at one of the set's sizes. Its line is drawn heavier
 * in the box the smaller it is, so it keeps one weight to the eye. Another company's mark (BRAND_MARKS) is drawn filled.
 */
export function Icon({ d, size, className }: { d: string; size: IconSize; className?: string }) {
  const px = ICON_SIZES[size];
  const mark = isBrandMark(d);
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      width={px}
      height={px}
      fill={mark ? "currentColor" : "none"}
      stroke={mark ? "none" : "currentColor"}
      strokeWidth={ICON_STROKES[size]}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d={d} transform={mark ? BRAND_MARK_INSET : undefined} />
    </svg>
  );
}
