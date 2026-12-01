// A technician's training (docs/decisions/0278-a-technician-in-training-takes-no-visits.md): they are in training
// through the day it is expected to end, and out of it from the next day on, or at once when ops clear the date. Booking,
// the dispatch board, a city's launch and the console all read it from here, so none can disagree.

/** Whether a technician whose training ends on `endsOn` is still in it on `today`, both India's dates. */
export const inTraining = (endsOn: string | null, today: string): boolean => endsOn !== null && endsOn >= today;

/**
 * The same for SQL: true once the technicians row `alias` is out of training, with India's date bound at the parameter
 * `today` ("?6").
 */
export const outOfTrainingSql = (alias: string, today: string): string =>
  `(${alias}.training_end_date IS NULL OR ${alias}.training_end_date < ${today})`;
