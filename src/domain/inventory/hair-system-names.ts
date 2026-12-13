// A hair system is named for the first fit it is sold as, then its spec (./hair-systems.ts): renaming the package
// renames its hair systems with it, the new name in front of the spec they keep.

/**
 * The rename of a package's hair systems from its first fit's name as it stands to `to`: it reads that name, so it
 * goes in the batch before the first fit's own rename.
 */
export const renamedHairSystems = (db: D1Database, tier: string, to: string, at: Date): D1PreparedStatement =>
  db
    .prepare(
      // Compared as text: D1 refuses a LIKE pattern over 50 bytes, which a package's name can be.
      `UPDATE consumables
       SET name = ?2 || substr(consumables.name, length(sold.name) + 1), updated_at = ?3
       FROM (SELECT name FROM services WHERE kind = 'first_fit' AND tier = ?1) AS sold
       WHERE consumables.code IN (SELECT code FROM hair_systems WHERE product = ?1)
         AND substr(consumables.name, 1, length(sold.name) + 3) = sold.name || ' · '`,
    )
    .bind(tier, to, at.toISOString());
