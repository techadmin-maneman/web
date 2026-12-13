// A time of day's box: a clock at its end, the same in every browser, where each draws its own or none.

import { GLYPHS } from "@maneman/brand/icons";
import type { ComponentProps } from "react";
import { TextInput } from "./Field.tsx";
import { Icon } from "./Icon.tsx";
import styles from "./time-input.module.css";

export function TimeInput(props: Omit<ComponentProps<typeof TextInput>, "type" | "icon" | "className">) {
  return (
    <div className={styles.box}>
      <TextInput {...props} type="time" className={styles.input} />
      <Icon className={styles.icon} d={GLYPHS.clock} size="sm" />
    </div>
  );
}
