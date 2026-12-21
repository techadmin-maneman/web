// A row's name on the Marketing page (./Brought.tsx, ./Agree.tsx): what it is, with what it belongs to beneath, and
// where it is made of rows of its own, the way to open them beneath it.

import { GLYPHS } from "@maneman/brand/icons";
import { Icon } from "@maneman/ui/Icon";
import { TextButton } from "@maneman/ui/TextLink";
import s from "./marketing.module.css";

export function Name(props: {
  readonly name: string;
  readonly sub?: string | undefined;
  readonly level: number;
  readonly opens: boolean;
  readonly open: boolean;
  readonly onFlip: () => void;
  readonly flat?: boolean;
}) {
  const { name, sub, level, opens, open, onFlip, flat = false } = props;
  const words = (
    <span className={s.words}>
      <span>{name}</span>
      {sub !== undefined && <small>{sub}</small>}
    </span>
  );
  if (flat) return words;
  if (!opens)
    return (
      <span className={s.opener} data-level={level}>
        <span className={s.turn} />
        {words}
      </span>
    );
  return (
    <TextButton tone="plain" quiet tight className={s.opener} data-level={level} aria-expanded={open} onClick={onFlip}>
      <span className={s.turn} data-open={open}>
        <Icon d={GLYPHS.chevron} size="sm" />
      </span>
      {words}
    </TextButton>
  );
}
