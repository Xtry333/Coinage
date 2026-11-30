# Product packaging variants

`product_packaging` owns each package's name, optional barcode, and preferred/archive status. A package is either a leaf with zero or more typed rows in `packaging_measurement`, or an outer package containing a specific version of another package of the same product. The old `item_packaging` table is retained as a deprecated migration snapshot and is no longer read or written by the application. The existing `Container` entity and optional FK are retained as shared format names only; sizes belong exclusively to product packaging.

## Usage

- Open an item's **Edit** page and use **Packaging variants** to add, duplicate, replace, correct, prefer, or archive a size.
- Use **Add measurement** to select only relevant fields. A named package with no measurements is valid; mass, volume and pieces are not mandatory.
- New purchases can default to the preferred variant. Selecting no packaging records a loose/unspecified item.
- Transfer and receipt editors offer only that product's variants, with **Add another size** available inline.
- Packaging changes are saved separately from the surrounding item/transfer form. Cancelling that form does not undo packaging changes.
- Leaf measurements are **net contents of one package**, not physical container weight or dimensions. Outer packages have no manually stored totals: all declared measurements are derived recursively from the contained package.
- Replacing a size creates a new variant and archives the old one. Historical purchases keep the original measurements. Archived variants remain visible on purchases already using them.
- Purchase lines are identified by their line ID. Repeated lines for the same product, package, and price retain their own quantities and discounts.
- Receipt matching compares total net contents in compatible units (`24 × 250 ml` matches a 6 l box of 24). Explicit sizes/counts take priority over price guesses; mismatched sizes require a selection.
- Price comparisons use the selected package's contents. Loose purchases and packages without measurements do not inherit deprecated item-level sizes.
- Stored leaf counts and contained-package counts must be integers from 1 to 2147483647. Derived total item counts may be larger, up to JavaScript's safe integer limit.

### Optional measurement kinds

| Kind       | Units                 | Example                        |
| ---------- | --------------------- | ------------------------------ |
| `mass`     | `g`, `kg`             | Cat litter: 6 kg               |
| `volume`   | `ml`, `cl`, `l`, `m3` | The same litter bag: 10 l      |
| `count`    | `pcs`                 | Tile box: 8 pieces             |
| `coverage` | `m2`                  | The same tile box: 1.44 m²     |
| `length`   | `mm`, `cm`, `m`       | Cable roll: 50 m               |
| `energy`   | `wh`, `kwh`           | Declared energy per fixed unit |

There can be at most one measurement of each kind per package. Values must be finite and positive, with integer pieces. Unit aliases `m²`, `m³`, `kWh`, `ks`, and `szt` are normalized on input. Empty measurements mean unknown/not applicable, never zero.

These are fixed package measurements, **not actual consumption on a bill or a purchase's quantity/pricing unit**. Purchase-level units and variable-weight measurements remain separate future work; do not create a new package for every electricity bill or weighing.

Ten boxes of tiles derive 14.4 m² and 80 pieces. Ten packages without an explicit pieces measurement do not acquire one: the deprecated `itemCount` response projection retains the old structural count for compatibility, but new measurement labels and per-piece rates use only declared pieces. Size-less named variants such as `Luzem` remain valid; this change does not introduce a separate packaging-form classification.

### Box of 24 cans

1. Create **Can** with volume **0.25 l** (and optionally item count **1**). No legacy container reference is required.
2. Create **Box**, select **Can** as its contained packaging, and enter contained count **24**. The calculated total is **6 l**, **24 individual items**, **0.25 l per item**.
3. A purchase of one box has transfer quantity **1** and the whole-box price. Buying two boxes means quantity **2**.
4. **Pallet** can contain **10 × Box**, deriving **60 l** and **240 cans**.

Containment uses a same-product self-FK. API validation and database constraints/triggers prevent missing/non-positive counts, cross-product links, direct/indirect cycles, manual outer totals, and nesting beyond 32 levels. Referenced packages cannot be deleted; archiving is supported.

Parents remain pinned to the chosen inner version. Replacing Can with a new 0.3 l version does not change an existing Box's 6 l total. Edit/replace Box explicitly to choose the new Can; historical purchases keep the old Box → Can chain.

### Correcting an existing package

- **Edit package** still archives the old variant and creates a replacement by default.
- To rename a package or fix an incorrect size without creating a new version, select **Correct existing package instead of archiving and replacing it**, then acknowledge the historical impact and **Save correction**.
- For old versions, enable **Show archived sizes** and choose **Correct archived package**. These corrections also require acknowledgment and leave the package archived and non-preferred.
- Corrections keep the same package ID. Past purchases and all packages containing that version reflect the corrected name and contents; purchase prices and quantities, other products, and shared container definitions are unchanged.
- The API requires both `correctExistingPackaging: true` and `acknowledgeHistoricalImpact: true` on `PUT /items/:itemId/packaging/:id`. Without correction mode, replacement behavior is unchanged. Corrections also validate affected outer packages for cycles, nesting limits, and unsafe totals.
- No additional database migration is needed.

### Editing shared format names

Use **Edit shared container** beside a packaging variant, or **Manage shared / legacy containers** beneath the packaging list to select any original definition, including unused containers. This is deliberately separate from product-specific **Edit package**.

- Shared names change only on records displaying that format's name. Named packaging variants keep their own names.
- Saving requires acknowledging the shared rename. Product measurements and historical purchase values stay unchanged.
- Shared size editing and global matching-size corrections are retired. Use the acknowledged **Correct existing package** action on the specific product package instead.
- Receipt matching and price comparisons read measurement arrays only. Unknown measurements stay unknown; no item-level or shared-container size fallback is used. A new product never inherits another product's shared size from its OCR name.
- The older multiple-transfer entry flow has no package selector and therefore displays no standardized contents price.

## Migration and compatibility

Back up the database, then run `yarn migration:run` before starting the updated development API. Production runs pending migrations on startup.

`1795175999000-NormalizeMeasurementUnits.ts` lowercases and trims all stored unit symbols (`L` → `l`, `KG` → `kg`, `ML` → `ml`, `CL` → `cl`, `G` → `g`) in legacy items, shared containers, and existing packaging snapshots, including archived variants. Numeric values, names, and currencies are unchanged. It runs before the packaging backfill on fresh upgrades so uppercase legacy sizes are recognized, and also handles databases where packaging is already installed. Its rollback intentionally keeps the normalized units, since original casing cannot be reconstructed.

`1795176000000-AddItemPackaging.ts` copies existing product/container pairs and deprecated per-product sizes into product-specific variants and links historical purchases. Legacy fields are retained. The most recently purchased variant becomes preferred.

`1795176001000-AddPackagingComposition.ts` adds independent packaging names, contained-package/count fields, same-product referential integrity, cycle/depth guards, and the recursive `item_packaging_contents` view. Existing container names are copied into package names once, with an ID-based fallback for unnamed packages. All existing measurements and flat multipack counts are preserved: the migration does not guess which historical packages contain other packages.

`1795900000000-AddOptionalPackagingMeasurements.ts` creates `product_packaging` and `packaging_measurement` and copies **all** existing package versions, including archived ones. IDs, names, barcodes, preference, container references, and containment links are preserved. Stored leaf weight, volume, and count become typed measurement rows; missing values stay missing. Unit casing is normalized in the new rows without changing the legacy snapshot.

Historical purchase `packaging_id` values remain unchanged; their same-product FK now targets `product_packaging`. Purchase quantities, prices, and discounts are not modified. The new `product_packaging_contents` view derives all measurements. The old table and its old contents view remain available for inspection but do not reflect subsequent edits. The new sequence is advanced beyond the copied IDs.

Back up the database and stop older API instances before migrating, then deploy the updated API and webapp together. The migration is transactional and deliberately fails rather than silently discarding malformed old measurements. Run `yarn migration:run` in development; production runs pending migrations on startup. A downgrade requires restoring a backup, since the old table cannot represent new coverage, length, or energy measurements.

`1795996801000-RetireLegacySizing.ts` completes the sizing cleanup:

- Copies all original shared container rows into `legacy_container_sizes` and every old item size into `legacy_item_sizes` for inspection. The application does not map or modify these snapshots, or the original `item_packaging` snapshot.
- Converts any remaining purchases with a non-null `container_id` but no `packaging_id` into archived, non-preferred product-specific leaf packages, one per item/container pair. Their current legacy measurements are copied with normalized units; unmeasured contents stay empty. These packages are separate from existing versions, including intentionally unmeasured ones.
- Leaves existing package IDs, containment links, measurements, and purchased values unchanged. Only the missing `packaging_id` links are filled in. Explicitly loose purchases (both IDs null) remain loose, even when an old item size exists.
- Fails transactionally on missing referenced containers or malformed referenced measurements, rather than silently losing historical contents. Invalid unused container sizes are preserved in the snapshot but never become active measurements.
- Drops `container.weight`, `weight_unit`, `volume`, `volume_unit`, `item_count`, and `item.container_size` / `container_size_unit`. The new version of `items_with_containers` exposes measurement arrays instead of legacy size projections.

New assignments must select a product `packagingId` (or null for loose/unspecified purchases). Container-only assignments are rejected; older clients editing a purchase can keep its existing package when they omit `packagingId` and do not change the item/container. Non-null item-level sizes, non-null shared-container sizes, and shared-size correction mode are rejected. Deploy the updated API and webapp together after migrating.

The packaging API accepts `measurements: [{ kind: 'coverage', value: 1.44, unit: 'm2' }]` and returns the same shape with normalized units. An explicitly supplied array (including `[]`) is authoritative over deprecated `weight`, `volume`, and `itemCount` fields. Old product-packaging inputs without `measurements` are still converted at the API boundary; this does not restore shared or item-level sizing. Compatibility package fields in responses are generated from measurements. Retired item/shared size response fields are null.

This migration is intentionally forward-only: the old shared-container model cannot represent the new product catalog losslessly. Rollback requires restoring a backup.

## Verification

Run the API and webapp test/typecheck targets through Nx. The PostgreSQL integration suite can be opted into with `COINAGE_PACKAGING_DB_TEST=1`:

```powershell
$env:COINAGE_PACKAGING_DB_TEST = '1'
$env:NODE_OPTIONS = '--require dotenv/config'
yarn nx test coinage-api --runInBand --testPathPatterns="item-packaging.integration|optional-packaging-measurements.integration|retire-legacy-sizing.integration|NormalizeMeasurementUnits" --skipNxCache
```

The integration suite uses a disposable schema inside a transaction and always rolls it back; application tables are not modified.
