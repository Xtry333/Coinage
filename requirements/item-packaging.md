# Product packaging variants

`product_packaging` owns each package's name, optional barcode, and preferred/archive status. A package is either a leaf with zero or more typed rows in `packaging_measurement`, or an outer package containing a specific version of another package of the same product. These are the only packaging tables. Purchases select `transfer_item.packaging_id`; loose/unspecified purchases use null. Shared containers and their deprecated snapshot tables have been retired.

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

These are fixed package measurements, **not actual consumption on a bill or a purchase's quantity/pricing unit**. Use variable-quantity mode below for weighing or metered quantities; do not create a fixed-size package for every weighing or bill.

### Variable quantities (for example kg without a fixed mass)

- In the package editor, set **Purchase quantity basis** to **Variable quantity · kg** and leave fixed measurements empty. The same product can still have separate fixed-size bags/boxes.
- `quantityUnit` is optional: null preserves existing package-count behavior. Supported units are `g`, `kg`, `ml`, `cl`, `l`, `m3`, `m2`, `mm`, `cm`, `m`, `wh`, and `kwh`. Aliases/casing are normalized by the API.
- For a kg variant, quantity **0.42** and unit price **18** mean **0.42 kg × 18 zł/kg = 7.56 zł**. No fixed 1 kg measurement is invented.
- Variable packages cannot have fixed contents, contain another package, or be contained. API validation and PostgreSQL triggers enforce this distinction.
- Changing the quantity basis, including kg ↔ g or fixed ↔ variable, requires a replacement variant. Corrections can rename a variable variant but cannot reinterpret historical quantities/prices.
- Price comparisons use the selected unit directly and normalize compatible units (0.018 zł/g = 18 zł/kg). Unit prices support six decimals; financial totals still use cents. Quantity summaries keep package counts, kg, etc. separate.
- Unit conversions that would lose rate precision or change the monetary line total are rejected without changing the selection or numbers. Keep the current unit in that case.
- Clearing a packaging selection retains the draft's numeric quantity/rate basis for a later reselection. An explicit no-packaging save still omits the unit. Inline-created packaging is subject to the same receipt-unit compatibility checks as existing options.
- Receipt extraction includes an optional `quantityUnit` for a weighed/metered purchase, distinct from a size printed in a product name. Review requires explicit confirmation, offers compatible variable packages, and converts quantity and price together when changing g ↔ kg, etc. New/unmatched weighed products need a catalog variant first, or an explicit no-packaging choice; the system never invents fixed contents from an OCR weight.
- The older multiple-transfer entry flow still has no package selector. Use the main transfer editor or receipt review for variable-quantity purchases.

Apply `1796083201000-AddVariablePackagingQuantity.ts` before starting the updated API. It adds nullable `product_packaging.quantity_unit`, integrity triggers, the V2 packaging view and six-decimal purchase unit prices. Existing variants and purchases are unchanged. Earlier migrations and SQL versions are not edited.

Ten boxes of tiles derive 14.4 m² and 80 pieces. Ten packages without an explicit pieces measurement do not acquire one: the deprecated `itemCount` response projection retains the old structural count for compatibility, but new measurement labels and per-piece rates use only declared pieces. Size-less named variants such as `Luzem` remain valid; this change does not introduce a separate packaging-form classification.

### Box of 24 cans

1. Create **Can** with volume **0.25 l** (and optionally item count **1**).
2. Create **Box**, select **Can** as its contained packaging, and enter contained count **24**. The calculated total is **6 l**, **24 individual items**, **0.25 l per item**.
3. A purchase of one box has transfer quantity **1** and the whole-box price. Buying two boxes means quantity **2**.
4. **Pallet** can contain **10 × Box**, deriving **60 l** and **240 cans**.

Containment uses a same-product self-FK. API validation and database constraints/triggers prevent missing/non-positive counts, cross-product links, direct/indirect cycles, manual outer totals, and nesting beyond 32 levels. Referenced packages cannot be deleted; archiving is supported.

Parents remain pinned to the chosen inner version. Replacing Can with a new 0.3 l version does not change an existing Box's 6 l total. Edit/replace Box explicitly to choose the new Can; historical purchases keep the old Box → Can chain.

### Correcting an existing package

- **Edit package** still archives the old variant and creates a replacement by default.
- To rename a package or fix an incorrect size without creating a new version, select the yellow **Correct existing package. This will affect historical purchases.** option, then **Save correction**. The option also supplies the API's historical-impact acknowledgment; there is no second confirmation checkbox.
- For old versions, enable **Show archived sizes** and choose **Correct archived package**. Correction mode stays selected with the same yellow notice; **Save correction** confirms the change and leaves the package archived and non-preferred.
- Corrections keep the same package ID. Past purchases and all packages containing that version reflect the corrected name and contents; purchase prices and quantities and other products are unchanged.
- The API requires both `correctExistingPackaging: true` and `acknowledgeHistoricalImpact: true` on `PUT /items/:itemId/packaging/:id`. Without correction mode, replacement behavior is unchanged. Corrections also validate affected outer packages for cycles, nesting limits, and unsafe totals.
- No additional database migration is needed.

### Packaging-only application model

The application uses product-specific package names, measurements, and containment only. There is no shared-container entity, manager, API, purchase reference, or package reference.

- The catalog endpoint is `GET /items/all/with-packaging`, returning `ItemWithPackagingDTO` with `packagingId`, `packagingName`, and `packagingMeasurements`.
- Item details expose `usedPackaging` and transfer-level package names/measurements. Retired item/shared-size fields and container DTOs are removed.
- Receipt review suggestions use `suggestedPackaging`, `availablePackaging`, `packagingConfidence`, and `needsPackagingConfirmation`. Suggestions carry product package IDs, never shared-container IDs.
- Receipt lines requiring packaging confirmation must explicitly select a package or choose no packaging before creating transfers. Excluded lines do not require a choice.
- Shared size editing and global corrections are removed. Use the acknowledged **Correct existing package** action on the specific product package instead.
- Receipt matching and price comparisons read measurement arrays only. Unknown measurements stay unknown; no item-level or shared-container size fallback is used. A new product never inherits another product's shared size from its OCR name.
- The older multiple-transfer entry flow has no package selector and therefore displays no standardized contents price.

## Migration and compatibility

Back up the database, then run `yarn migration:run` before starting the updated development API. Production runs pending migrations on startup.

The migrations below describe successive upgrade stages. Earlier migrations and their versioned SQL remain immutable so older installations can still upgrade; the final cleanup removes the temporary snapshots retained by earlier stages.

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

New assignments select a product `packagingId` (or null for loose/unspecified purchases). Omitting `packagingId` when editing the same product preserves the line's existing selection; explicit null clears it. Deploy the updated API and webapp together after migrating.

The packaging API accepts `measurements: [{ kind: 'coverage', value: 1.44, unit: 'm2' }]` and returns the same shape with normalized units. An explicitly supplied array (including `[]`) is authoritative over deprecated package `weight`, `volume`, and `itemCount` fields. Old product-packaging inputs without `measurements` are still converted at the API boundary; this does not restore shared or item-level sizing. Compatibility package fields in responses are generated from measurements, not legacy tables.

`1796083200000-RetireLegacyContainers.ts` removes the remaining obsolete storage and references:

- Drops `container`, `item_packaging`, `legacy_container_sizes`, and `legacy_item_sizes`, plus the obsolete `item_packaging_contents` view and its cycle-check helper. This intentionally supersedes the earlier requirement to retain the original packaging snapshot.
- Drops `container_id` and its local constraints/indexes from `product_packaging` and `transfer_item`. Package IDs, archived versions, names, barcodes, containment links, measurements, prices, quantities, discounts, and loose selections are unchanged.
- Replaces `items_with_containers` with `items_with_packaging`. The active `product_packaging_contents` view and current integrity triggers remain.
- Converts persisted AI receipt review suggestions to package IDs and measurement arrays. Raw extraction, product identity, price and quantity are preserved; an invalid old suggestion requires a new selection.
- Locks the affected tables and refuses cleanup if a container-linked purchase lacks valid product packaging or an original package was never migrated. Drops use the default `RESTRICT`, never `CASCADE`: unexpected dependencies abort the transaction.

Back up and verify a restore **before** applying the final cleanup. Stop older API instances, apply the forward migration, and deploy the API/webapp together. The removed compatibility endpoints and fields are not supported by older clients.

This migration is intentionally forward-only: the old shared-container model cannot represent the new product catalog losslessly. Rollback requires restoring a backup.

## Verification

Run the API and webapp test/typecheck targets through Nx. The PostgreSQL integration suite can be opted into with `COINAGE_PACKAGING_DB_TEST=1`:

```powershell
$env:COINAGE_PACKAGING_DB_TEST = '1'
$env:NODE_OPTIONS = '--require dotenv/config'
yarn nx test coinage-api --runInBand --testPathPatterns="item-packaging.integration|optional-packaging-measurements.integration|retire-legacy-sizing.integration|retire-legacy-containers.integration|NormalizeMeasurementUnits" --skipNxCache
```

The integration suite uses a disposable schema inside a transaction and always rolls it back; application tables are not modified.
