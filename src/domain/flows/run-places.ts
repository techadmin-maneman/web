// Which version a run is on and where it stands, as SQL over its row, whichever release can run that version
// (migrations/0320_flow_engines.sql).

/** The version run `r` is on, and its place there. */
export const versionOf = (r: string): string => `COALESCE(${r}.on_version, ${r}.walked_version, ${r}.version)`;
export const stepOf = (r: string): string => `IIF(${r}.on_version IS NULL, ${r}.step, ${r}.on_step)`;
export const leftOf = (r: string): string => `IIF(${r}.on_version IS NULL, ${r}.step_left, ${r}.on_left)`;
/** What an UPDATE sets a run's place to: in its own columns, or in the release before's where that runs its version. */
export const placeSet = (step: string, left: string): string =>
  `step = IIF(on_version IS NULL, ${step}, NULL), step_left = IIF(on_version IS NULL, ${left}, NULL),
   on_step = IIF(on_version IS NULL, NULL, ${step}), on_left = IIF(on_version IS NULL, NULL, ${left})`;
/** What an ended run's place is set to. */
export const NO_PLACE = "step = NULL, step_left = NULL, on_step = NULL, on_left = NULL, step_since = NULL";
