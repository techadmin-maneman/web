// The one campaign link a person counts on (docs/decisions/0421-one-campaign-link-a-person.md): the one ops tagged them
// to, else their first touch's, else none. Every figure and list of a link's people reads it here, so no two differ.

/**
 * The people a link counts, in SQL over the link's ID, each once as `person_id`: those tagged to it, and those whose
 * first touch came through it and who are tagged to none. Nobody erased counts on any.
 */
export const peopleOnLinkSql = (link: string): string => `(
    SELECT tagged.person_id FROM person_attribution tagged JOIN people held ON held.id = tagged.person_id
      WHERE tagged.tagged_link_id = ${link} AND held.erased_at IS NULL
    UNION ALL
    SELECT came.person_id FROM touches first_touch JOIN person_attribution came ON came.first_touch_id = first_touch.id
      JOIN people held ON held.id = came.person_id
      WHERE first_touch.link_id = ${link} AND came.tagged_link_id IS NULL AND held.erased_at IS NULL)`;

/**
 * The day a person counts on, in SQL over their `people` row and person_attribution: when they first reached us, else
 * when we first had their details. Never the day they were tagged.
 */
export const reachedAtSql = (person: string, attribution: string): string =>
  `COALESCE((SELECT reached.at FROM touches reached WHERE reached.id = ${attribution}.first_touch_id), ${person}.created_at)`;
