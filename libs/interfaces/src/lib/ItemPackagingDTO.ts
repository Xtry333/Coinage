import {
    formatPackagingMeasurement,
    getPackagingMeasurements,
    legacyPackagingContents,
    PackagingMeasurement,
    packagingQuantityLabel,
} from './PackagingMeasurement';

export interface ItemPackagingInput {
    name?: string | null;
    /** A variable purchase quantity unit (for example kg); excludes fixed contents measurements. */
    quantityUnit?: string | null;
    containedPackagingId?: number | null;
    containedCount?: number | null;
    measurements?: PackagingMeasurement[];
    /** @deprecated Use measurements. */
    weight?: number | null;
    /** @deprecated Use measurements. */
    weightUnit?: string | null;
    /** @deprecated Use measurements. */
    volume?: number | null;
    /** @deprecated Use measurements. */
    volumeUnit?: string | null;
    /** @deprecated Use measurements. */
    itemCount?: number | null;
    barcode?: string | null;
    isPreferred?: boolean;
}

export interface ItemPackagingSaveInput extends ItemPackagingInput {
    correctExistingPackaging?: boolean;
    acknowledgeHistoricalImpact?: boolean;
}

export interface ItemPackagingDTO extends ItemPackagingInput {
    id: number;
    itemId: number;
    isPreferred: boolean;
    isArchived: boolean;
    /** Present in packaging listings; false when referenced by purchases, other packages or linked-item rules. */
    canDelete?: boolean;
    containedPackagingName?: string | null;
    nestingDepth?: number;
}

export type PackagingContents = ReturnType<typeof legacyPackagingContents> & { measurements: PackagingMeasurement[] };

/** Leaf measurements are stored; outer-package totals are always derived from the selected version. */
export function calculatePackagingContents(
    packaging: ItemPackagingInput,
    variants: ReadonlyMap<number, ItemPackagingInput>,
    path: ReadonlySet<number> = new Set(),
): PackagingContents {
    const id = packaging.containedPackagingId;
    if (packaging.quantityUnit) {
        if (path.size > 0) throw new Error('Variable-quantity packaging cannot be contained in another package.');
        if (id != null || getPackagingMeasurements(packaging).length > 0) {
            throw new Error('Variable-quantity packaging cannot have fixed contents or containment.');
        }
    }
    if (id == null) {
        const measurements = getPackagingMeasurements(packaging);
        return { ...legacyPackagingContents(measurements), measurements };
    }
    if (path.has(id)) throw new Error('Packaging cannot contain itself or form a cycle.');
    if (path.size >= 31) throw new Error('Packaging nesting cannot exceed 32 levels.');
    const count = packaging.containedCount;
    if (!Number.isSafeInteger(count) || count == null || count <= 0 || count > 2147483647) throw new Error('Contained count must be a positive integer.');
    const child = variants.get(id);
    if (!child) throw new Error('Contained packaging must belong to the same product.');
    const contents = calculatePackagingContents(child, variants, new Set([...path, id]));
    const measurements = contents.measurements.map((measurement) => ({ ...measurement, value: measurement.value * count }));
    const itemCount = (contents.itemCount ?? 1) * count;
    if (
        measurements.some(
            (measurement) =>
                !Number.isFinite(measurement.value) || measurement.value <= 0 || (measurement.kind === 'count' && !Number.isSafeInteger(measurement.value)),
        ) ||
        !Number.isSafeInteger(itemCount) ||
        itemCount <= 0
    ) {
        throw new Error('Calculated package contents are too large.');
    }
    // Preserve the old structural count projection without inventing a declared pieces measurement.
    return { ...legacyPackagingContents(measurements), itemCount, measurements };
}

export function packagingLabel(packaging: ItemPackagingInput & { containedPackagingName?: string | null }): string {
    return (
        [
            packaging.name,
            packaging.quantityUnit ? packagingQuantityLabel(packaging.quantityUnit) : null,
            packaging.containedPackagingId != null
                ? `${packaging.containedCount} × ${packaging.containedPackagingName || `package #${packaging.containedPackagingId}`}`
                : null,
            ...getPackagingMeasurements(packaging)
                .filter((measurement) => measurement.kind !== 'count' || packaging.containedPackagingId == null)
                .map((measurement) => (measurement.kind === 'count' ? `${measurement.value} per pack` : formatPackagingMeasurement(measurement))),
        ]
            .filter(Boolean)
            .join(' · ') || 'Unspecified packaging'
    );
}

export function packagingPerItemLabel(packaging: ItemPackagingInput): string {
    const measurements = getPackagingMeasurements(packaging);
    const count = measurements.find((measurement) => measurement.kind === 'count')?.value;
    if (count == null || !Number.isSafeInteger(count) || count <= 1) return '';
    return measurements
        .filter((measurement) => measurement.kind !== 'count')
        .map((measurement) => formatPackagingMeasurement({ ...measurement, value: Number((measurement.value / count).toPrecision(6)) }))
        .join(' · ');
}
