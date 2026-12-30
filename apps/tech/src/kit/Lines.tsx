import styles from "./kit.module.css";

/** What stands under a row's name, a line each. */
export const Lines = ({ of }: { readonly of: readonly string[] }) =>
  of.map((line) => (
    <span key={line} className={styles.metaLine}>
      {line}
    </span>
  ));
